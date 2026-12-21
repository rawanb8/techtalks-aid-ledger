// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { validateRegistration } from "../../../src/features/beneficiaries/registration-validation";
import type { BeneficiaryRegistrationData } from "../../../src/types/beneficiary-registration";
import { createRegistrationHandler } from "../../../supabase/functions/register-beneficiary/handler";

type Dependencies = Parameters<typeof createRegistrationHandler>[0];

const verifyUser = vi.fn<Dependencies["verifyUser"]>();
const findStaff = vi.fn<Dependencies["findStaff"]>();
const register = vi.fn<Dependencies["register"]>();
const recover = vi.fn<Dependencies["recover"]>();
const handler = createRegistrationHandler({
  allowedOrigins: ["http://localhost:3000"],
  verifyUser,
  findStaff,
  register,
  recover,
});

const requestData = { family_name: "Hassan Family", area: "Beirut" };
const persisted: BeneficiaryRegistrationData = {
  id: "a0a3fc52-d369-47c0-b602-ccb1cedb0f06",
  family_name: "Hassan Family",
  status: "active",
  qr_token: "deb59155-e0bc-454b-b381-302110000c41",
  possible_duplicates: [],
};

function post(body: unknown = requestData, authorization: string | null = "Bearer token") {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (authorization !== null) headers.set("Authorization", authorization);
  return handler(
    new Request("https://example.test/functions/v1/register-beneficiary", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  verifyUser.mockResolvedValue({ data: { user: { id: "verified-staff-id" } }, error: null });
  findStaff.mockResolvedValue({ data: { role: "volunteer" }, error: null });
  register.mockResolvedValue({ data: persisted, error: null });
});

describe("registration authentication and permissions", () => {
  it("allows browser preflight without running authentication or persistence", async () => {
    const response = await handler(
      new Request("https://example.test/functions/v1/register-beneficiary", {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:3000",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization, apikey, content-type, x-client-info",
        },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    expect(response.headers.get("access-control-allow-methods")).toBe("POST, GET, DELETE, OPTIONS");
    expect(response.headers.get("access-control-allow-headers")).toContain("authorization");
    expect(verifyUser).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it.each([null, "", "Basic token", "Bearer", "Bearer first second"])(
    "rejects an absent or malformed bearer header (%j)",
    async (authorization) => {
      expect((await post({}, authorization)).status).toBe(401);
      expect(verifyUser).not.toHaveBeenCalled();
      expect(findStaff).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
    },
  );

  it("returns 401 for an invalid session and skips the staff lookup", async () => {
    verifyUser.mockResolvedValue({ data: { user: null }, error: { status: 401 } });

    expect((await post()).status).toBe(401);
    expect(verifyUser).toHaveBeenCalledWith("token");
    expect(findStaff).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it("rejects an expired session reported by the Supabase SDK before profile lookup or writing", async () => {
    const authFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { code: "bad_jwt", message: "JWT expired" },
          { status: 401, headers: { "X-Supabase-Api-Version": "2024-01-01" } },
        ),
      );
    const supabase = createClient("https://registration-test.supabase.co", "test-public-key", {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: authFetch },
    });
    verifyUser.mockImplementation((token) => supabase.auth.getUser(token));

    const response = await post(requestData, "Bearer expired-test-token");

    expect(authFetch).toHaveBeenCalledOnce();
    const authRequest = new Request(...authFetch.mock.calls[0]);
    expect(new URL(authRequest.url).pathname).toBe("/auth/v1/user");
    expect(authRequest.headers.get("authorization")).toBe("Bearer expired-test-token");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ success: false, error: "Invalid session" });
    expect(findStaff).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it.each([null, { role: "other" }])(
    "rejects a caller with an ineligible profile (%j)",
    async (data) => {
      findStaff.mockResolvedValue({ data, error: null });

      expect((await post({ ...requestData, role: "coordinator" })).status).toBe(403);
      expect(findStaff).toHaveBeenCalledWith("verified-staff-id");
      expect(register).not.toHaveBeenCalled();
    },
  );

  it.each(["volunteer", "coordinator"])(
    "allows a verified %s and uses the verified user ID",
    async (role) => {
      findStaff.mockResolvedValue({ data: { role }, error: null });

      const response = await post({ ...requestData, registered_by: "frontend-supplied-id" });

      expect(response.status).toBe(201);
      // AID-229: no Origin header (not a browser request), so no CORS grant.
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ success: true, data: persisted });
      expect(register).toHaveBeenCalledExactlyOnceWith({
        p_family_name: requestData.family_name,
        p_area: requestData.area,
        p_phone: null,
        p_registered_by: "verified-staff-id",
      });
    },
  );
});

describe("registration input validation", () => {
  it("returns 400 for malformed JSON before calling the RPC", async () => {
    const response = await handler(
      new Request("https://example.test", {
        method: "POST",
        headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
        body: "{",
      }),
    );

    expect(response.status).toBe(400);
    expect(register).not.toHaveBeenCalled();
  });

  it.each([
    ["array body", []],
    ["null body", null],
    ["missing family name", { area: "Beirut" }],
    ["empty family name", { ...requestData, family_name: "" }],
    ["whitespace-only family name", { ...requestData, family_name: " \t\n " }],
    ["non-string family name", { ...requestData, family_name: 123 }],
    ["single non-whitespace character", { ...requestData, family_name: " \tأ " }],
    ["overlong family name", { ...requestData, family_name: "أ".repeat(151) }],
    ["missing area", { family_name: requestData.family_name }],
    ["non-string area", { ...requestData, area: 123 }],
    ["whitespace-only area", { ...requestData, area: " \t " }],
    ["overlong area", { ...requestData, area: "أ".repeat(101) }],
    ["non-string phone", { ...requestData, phone: 3100200 }],
    ["null phone", { ...requestData, phone: null }],
    ["blank phone", { ...requestData, phone: " " }],
    ["unnormalized phone", { ...requestData, phone: "+961 3 123 456" }],
    ["overlong normalized phone", { ...requestData, phone: "+1234567890123456" }],
  ])("returns 400 without writing for %s", async (_label, input) => {
    expect((await post(input)).status).toBe(400);
    expect(register).not.toHaveBeenCalled();
  });

  it("accepts the frontend-normalized phone and the agreed Unicode length limits", async () => {
    const familyName = `${"𐐀".repeat(75)} \u00a0${"ب".repeat(75)}`;
    const area = "𐐀".repeat(100);
    const frontend = validateRegistration({
      family_name: ` ${familyName} `,
      area: ` ${area} `,
      phone: "03 123 456",
    });
    if (!frontend.valid) throw new Error("Expected the frontend to accept these fields");

    const response = await post(frontend.payload);

    expect(response.status).toBe(201);
    expect(register).toHaveBeenCalledWith({
      p_family_name: familyName,
      p_area: area,
      p_phone: "+9613123456",
      p_registered_by: "verified-staff-id",
    });
  });

  it("rejects 151 non-whitespace family name characters even with internal separators", async () => {
    const family_name = `${"𐐀".repeat(75)} \u00a0${"ب".repeat(76)}`;
    expect((await post({ ...requestData, family_name })).status).toBe(400);
    expect(register).not.toHaveBeenCalled();
  });
});

describe("registration RPC results", () => {
  it("returns pending duplicate warnings with 201 and only the contract fields", async () => {
    const warning = {
      beneficiary_id: "3451fa38-d9d6-48a2-8a82-ab905e363675",
      review_status: "pending",
    };
    register.mockResolvedValue({
      data: {
        ...persisted,
        internal_field: "private",
        possible_duplicates: [{ ...warning, internal_field: "private" }],
      },
      error: null,
    });

    const response = await post();

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      data: { ...persisted, possible_duplicates: [warning] },
    });
  });

  it.each([
    ["AL400", 400, "Invalid registration information"],
    ["AL403", 403, "Access denied"],
  ])(
    "maps RPC error %s to HTTP %s without exposing database details",
    async (code, status, message) => {
      register.mockResolvedValue({
        data: null,
        error: { code, message: "Private database message", details: "Private database details" },
      });

      const response = await post();

      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ success: false, error: message });
      expect(register).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["missing database RPC", null, { code: "PGRST202", message: "Internal function details" }],
    [
      "database constraint failure",
      null,
      { code: "23514", message: "Internal constraint details" },
    ],
    ["missing result", null, null],
    ["missing warning list", { ...persisted, possible_duplicates: undefined }, null],
    ["invalid QR token", { ...persisted, qr_token: "not-a-uuid" }, null],
    [
      "invalid review status",
      {
        ...persisted,
        possible_duplicates: [{ beneficiary_id: persisted.id, review_status: "confirmed" }],
      },
      null,
    ],
  ])("returns a safe 500 for %s", async (_label, data, error) => {
    register.mockResolvedValue({ data, error });

    const response = await post();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "Registration failed" });
    expect(register).toHaveBeenCalledOnce();
  });

  it("returns a safe 500 without retrying when the RPC rejects", async () => {
    register.mockRejectedValueOnce(new Error("Internal RPC transport details"));

    const response = await post();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "Registration failed" });
    expect(register).toHaveBeenCalledOnce();
  });

  it("returns 500 for a staff lookup failure before attempting the write", async () => {
    findStaff.mockResolvedValue({ data: null, error: { message: "Internal database details" } });

    const response = await post();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "Registration failed" });
    expect(register).not.toHaveBeenCalled();
  });

  it("returns 500 when the authentication service is unavailable", async () => {
    verifyUser.mockResolvedValue({ data: { user: null }, error: { status: 503 } });

    expect((await post()).status).toBe(500);
    expect(findStaff).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });
});

describe("keyed registration and reconciliation", () => {
  const key = "b1234567-1234-4234-8234-123456789abc";
  function keyed(method: "GET" | "POST", requestKey = key) {
    return handler(new Request("https://example.test/functions/v1/register-beneficiary", {
      method,
      headers: { Authorization: "Bearer token", "Idempotency-Key": requestKey },
      ...(method === "POST" ? { body: JSON.stringify({ ...requestData, registered_by: "spoofed" }) } : {}),
    }));
  }

  it("returns the original minimal receipt with HTTP 200 on replay", async () => {
    register.mockResolvedValue({ data: { ...persisted, replayed: true }, error: null });
    const response = await keyed("POST");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: persisted });
    expect(register).toHaveBeenCalledWith({
      p_family_name: requestData.family_name, p_area: requestData.area, p_phone: null,
      p_registered_by: "verified-staff-id", p_idempotency_key: key,
    });
  });

  it("returns 409 on changed input and rejects malformed keys", async () => {
    register.mockResolvedValue({ data: null, error: { code: "AL409" } });
    expect((await keyed("POST")).status).toBe(409);
    expect((await keyed("POST", "invalid")).status).toBe(400);
    expect(register).toHaveBeenCalledOnce();
  });

  it("looks up only the verified actor and reports absent receipts as unknown", async () => {
    recover.mockResolvedValueOnce({ data: null, error: null });
    const missing = await keyed("GET");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ success: false, error: "No committed receipt found; outcome unknown" });
    expect(recover).toHaveBeenCalledWith({ p_actor: "verified-staff-id", p_idempotency_key: key });
    recover.mockResolvedValueOnce({ data: persisted, error: null });
    expect((await keyed("GET")).status).toBe(200);
    expect(register).not.toHaveBeenCalled();
  });
});
