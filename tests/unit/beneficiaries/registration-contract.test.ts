// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { registerBeneficiary } from "../../../src/features/beneficiaries/registration-api";
import { validateRegistration } from "../../../src/features/beneficiaries/registration-validation";
import { createRegistrationHandler } from "../../../supabase/functions/register-beneficiary/handler";
import type { BeneficiaryRegistrationData } from "../../../src/types/beneficiary-registration";

const browserClient = vi.hoisted(() => vi.fn());
vi.mock("../../../src/lib/supabase/browser", () => ({ getSupabaseBrowserClient: browserClient }));

type Dependencies = Parameters<typeof createRegistrationHandler>[0];
const verifyUser = vi.fn<Dependencies["verifyUser"]>();
const findStaff = vi.fn<Dependencies["findStaff"]>();
const register = vi.fn<Dependencies["register"]>();
const handler = createRegistrationHandler({
  verifyUser,
  findStaff,
  register,
  recover: vi.fn<Dependencies["recover"]>(),
});
const staffId = "11111111-1111-4111-8111-111111111111";
const saved: BeneficiaryRegistrationData = {
  id: "a0a3fc52-d369-47c0-b602-ccb1cedb0f06",
  family_name: "El Haddad",
  status: "active",
  qr_token: "deb59155-e0bc-454b-b381-302110000c41",
  possible_duplicates: [
    { beneficiary_id: "3451fa38-d9d6-48a2-8a82-ab905e363675", review_status: "pending" },
  ],
};

function connect(transport: typeof fetch) {
  browserClient.mockReturnValue(
    createClient("https://registration-test.supabase.co", "test-public-key", {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: "Bearer synthetic-staff-session" }, fetch: transport },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  verifyUser.mockResolvedValue({ data: { user: { id: staffId } }, error: null });
  register.mockResolvedValue({ data: saved, error: null });
  connect(async (...args) => handler(new Request(...args)));
});

describe("registration client / Edge Function contract (mocked database RPC)", () => {
  it.each(["coordinator", "volunteer"])(
    "reconciles cancellation for the verified %s actor",
    async (role) => {
      findStaff.mockResolvedValue({ data: { role }, error: null });
      const key = "10000000-0000-4000-8000-000000000001";
      const cancel = vi
        .fn()
        .mockResolvedValue({ data: { status: "cancelled", request_key: key }, error: null });
      const endpoint = createRegistrationHandler({
        verifyUser,
        findStaff,
        register,
        recover: vi.fn(),
        cancel,
      });
      const result = await endpoint(
        new Request("https://example.test", {
          method: "DELETE",
          headers: { Authorization: "Bearer synthetic-staff-session", "Idempotency-Key": key },
        }),
      );
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({
        success: true,
        data: { status: "cancelled", request_key: key },
      });
      expect(cancel).toHaveBeenCalledWith({ p_actor: staffId, p_idempotency_key: key });
      expect(register).not.toHaveBeenCalled();
      expect(result.headers.get("Cache-Control")).toBe("no-store");
    },
  );
  it("returns a committed receipt when cancellation encounters a completed registration", async () => {
    findStaff.mockResolvedValue({ data: { role: "coordinator" }, error: null });
    const endpoint = createRegistrationHandler({
      verifyUser,
      findStaff,
      register,
      recover: vi.fn(),
      cancel: vi.fn().mockResolvedValue({ data: saved, error: null }),
    });
    const result = await endpoint(
      new Request("https://example.test", {
        method: "DELETE",
        headers: {
          Authorization: "Bearer staff",
          "Idempotency-Key": "10000000-0000-4000-8000-000000000001",
        },
      }),
    );
    expect(await result.json()).toEqual({ success: true, data: saved });
    expect(register).not.toHaveBeenCalled();
  });
  it("denies cancellation by a nonstaff profile before the RPC", async () => {
    findStaff.mockResolvedValue({ data: null, error: null });
    const cancel = vi.fn();
    const endpoint = createRegistrationHandler({
      verifyUser,
      findStaff,
      register,
      recover: vi.fn(),
      cancel,
    });
    const response = await endpoint(
      new Request("https://example.test", {
        method: "DELETE",
        headers: {
          Authorization: "Bearer staff",
          "Idempotency-Key": "10000000-0000-4000-8000-000000000001",
        },
      }),
    );
    expect(response.status).toBe(403);
    expect(cancel).not.toHaveBeenCalled();
  });
  it.each(["coordinator", "volunteer"])(
    "passes the %s submission through the SDK and handler",
    async (role) => {
      findStaff.mockResolvedValue({ data: { role }, error: null });
      const fields = {
        family_name: " El   Haddad ",
        area: " Tripoli ",
        phone: role === "volunteer" ? "03 123 456" : "",
      };
      const validated = validateRegistration(fields);
      if (!validated.valid) throw new Error("Expected valid synthetic input");

      const result = await registerBeneficiary(validated.payload);

      expect(verifyUser).toHaveBeenCalledWith("synthetic-staff-session");
      expect(register).toHaveBeenCalledExactlyOnceWith({
        p_family_name: "El   Haddad",
        p_area: "Tripoli",
        p_phone: role === "volunteer" ? "+9613123456" : null,
        p_registered_by: staffId,
      });
      expect(result).toEqual({ success: true, data: saved });
      expect(result.success && result.data.status).toBe("active");
      expect(validated.payload).not.toHaveProperty("id");
      expect(validated.payload).not.toHaveProperty("qr_token");
    },
  );

  it("treats a lost response after the mocked write as unknown and never retries it", async () => {
    findStaff.mockResolvedValue({ data: { role: "volunteer" }, error: null });
    connect(async (...args) => {
      const response = await handler(new Request(...args));
      expect(response.status).toBe(201);
      throw new TypeError("Synthetic response lost after the write");
    });

    const result = await registerBeneficiary({ family_name: "El Haddad", area: "Tripoli" });

    expect(result).toMatchObject({ success: false, outcome: "unknown" });
    expect(register).toHaveBeenCalledOnce();
  });

  it("returns a definite rejection when the handler refuses an unauthorized profile", async () => {
    findStaff.mockResolvedValue({ data: null, error: null });
    expect(await registerBeneficiary({ family_name: "El Haddad", area: "Tripoli" })).toMatchObject({
      success: false,
      outcome: "rejected",
    });
    expect(register).not.toHaveBeenCalled();
  });
});
