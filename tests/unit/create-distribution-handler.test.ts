// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDistributionHandler,
  databaseFailure,
  type CreationDependencies,
} from "../../supabase/functions/create-distribution/handler";
import {
  parseCreationInput,
  parseCreateReceipt,
  validRoundName,
} from "../../supabase/functions/_shared/distribution-creation";

const actor = "10000000-0000-4000-8000-000000000001";
const key = "20000000-0000-4000-8000-000000000001";
const id = "30000000-0000-4000-8000-000000000001";
const input = { name: "Winter aid", distribution_date: "2026-12-10" };
const receipt = {
  round: { id, ...input, status: "planned" },
  added_count: 0,
  already_assigned_count: 0,
  rejected_count: 0,
  assignments: [],
  stats: { assigned: 0, completed: 0, pending: 0 },
  replayed: false,
};
const deps = {
  verifyUser: vi.fn<CreationDependencies["verifyUser"]>(),
  findStaff: vi.fn<CreationDependencies["findStaff"]>(),
  create: vi.fn<CreationDependencies["create"]>(),
  allowedOrigins: ["https://app.example.test"],
};
const handler = createDistributionHandler(deps);
function post(body: unknown = input, headers: Record<string, string> = {}) {
  return handler(
    new Request("https://api.example.test", {
      method: "POST",
      headers: {
        Authorization: "Bearer session",
        "Content-Type": "application/json",
        "Idempotency-Key": key,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  deps.verifyUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
  deps.findStaff.mockResolvedValue({ data: { role: "coordinator" }, error: null });
  deps.create.mockResolvedValue({ data: receipt, error: null });
});
describe("protected API-05", () => {
  it("creates with a single RPC, session actor and default empty selection", async () => {
    const response = await post({ ...input, name: " Winter   aid " });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ success: true, data: receipt });
    expect(deps.create).toHaveBeenCalledExactlyOnceWith({
      p_name: "Winter aid",
      p_distribution_date: input.distribution_date,
      p_beneficiary_ids: [],
      p_actor: actor,
      p_idempotency_key: key,
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
  it("accepts a past date and canonicalizes eligible IDs before one atomic call", async () => {
    const assigned = {
      ...receipt,
      round: { ...receipt.round, distribution_date: "0001-01-01" },
      added_count: 1,
      assignments: [
        { id: actor, round_id: id, beneficiary_id: id, assigned_at: "2026-12-06T10:00:00Z" },
      ],
      stats: { assigned: 1, completed: 0, pending: 1 },
    };
    deps.create.mockResolvedValue({ data: assigned, error: null });
    const response = await post({
      ...input,
      distribution_date: "0001-01-01",
      beneficiary_ids: [id.toUpperCase(), id],
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ success: true, data: assigned });
    expect(deps.create).toHaveBeenCalledExactlyOnceWith({
      p_name: input.name,
      p_distribution_date: "0001-01-01",
      p_beneficiary_ids: [id],
      p_actor: actor,
      p_idempotency_key: key,
    });
  });
  it("returns 200 for an immutable replay", async () => {
    deps.create.mockResolvedValue({ data: { ...receipt, replayed: true }, error: null });
    const response = await post();
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ ...receipt, replayed: true });
  });
  it("scopes replay to the verified coordinator even when another actor supplies the same key", async () => {
    const otherActor = "10000000-0000-4000-8000-000000000002";
    const otherId = "30000000-0000-4000-8000-000000000002";
    deps.create.mockImplementation(async ({ p_actor }) => ({
      data: p_actor === actor ? { ...receipt, replayed: true } : { ...receipt, round: { ...receipt.round, id: otherId } },
      error: null,
    }));
    expect((await post()).status).toBe(200);
    deps.verifyUser.mockResolvedValue({ data: { user: { id: otherActor } }, error: null });
    const response = await post();
    expect(response.status).toBe(201);
    expect((await response.json()).data.round.id).toBe(otherId);
    expect(deps.create).toHaveBeenLastCalledWith(expect.objectContaining({ p_actor: otherActor, p_idempotency_key: key }));
    expect((await post({ ...input, actor })).status).toBe(400);
    expect(deps.create).toHaveBeenCalledTimes(2);
  });
  it.each([
    {},
    { ...input, name: "" },
    { ...input, name: " x " },
    { ...input, name: "a ".repeat(100) },
    { ...input, name: "a".repeat(1001) },
    { ...input, name: "Bad\nName" },
    { ...input, name: "Bad\u0085Name" },
    { ...input, name: null },
    { name: "Winter aid" },
    { ...input, distribution_date: "2025-02-29" },
    { ...input, distribution_date: "2026-04-31" },
    { ...input, distribution_date: "0000-01-01" },
    { ...input, distribution_date: "infinity" },
    { ...input, distribution_date: "2026-1-1" },
    { ...input, beneficiary_ids: null },
    { ...input, beneficiary_ids: [null] },
    { ...input, beneficiary_ids: ["bad"] },
    { ...input, beneficiary_ids: [[id]] },
    { ...input, beneficiary_ids: Array(1001).fill(id) },
    { ...input, status: "active" },
    { ...input, actor },
    { ...input, counts: 10 },
    null,
    [],
  ])("rejects invalid input without invoking the RPC (%#)", async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(deps.create).not.toHaveBeenCalled();
  });
  it.each(["", "not-a-uuid"])("requires UUID key (%s)", async (value) => {
    expect((await post(input, { "Idempotency-Key": value })).status).toBe(400);
  });
  it("rejects missing key, wrong content type and malformed JSON", async () => {
    for (const req of [
      new Request("https://api.example.test", {
        method: "POST",
        headers: { Authorization: "Bearer session", "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
      new Request("https://api.example.test", {
        method: "POST",
        headers: {
          Authorization: "Bearer session",
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: "{",
      }),
    ])
      expect((await handler(req)).status).toBe(400);
    expect((await post(input, { "Content-Type": "text/plain" })).status).toBe(400);
  });
  it.each([null, "volunteer"])("rejects missing profile/volunteer (%s)", async (role) => {
    deps.findStaff.mockResolvedValue({ data: role ? { role } : null, error: null });
    const response = await post();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(deps.create).not.toHaveBeenCalled();
  });
  it.each(["", "Basic token", "Bearer first second"])(
    "rejects absent/invalid authorization (%s)",
    async (Authorization) => {
      const response = await post(input, { Authorization });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        success: false,
        error: { code: "SIGN_IN_REQUIRED" },
      });
      expect(deps.create).not.toHaveBeenCalled();
      expect(deps.verifyUser).not.toHaveBeenCalled();
    },
  );
  it.each([401, 403])("rejects expired/invalid sessions (%s)", async (status) => {
    deps.verifyUser.mockResolvedValue({ data: { user: null }, error: { status } });
    expect((await post()).status).toBe(401);
    expect(deps.findStaff).not.toHaveBeenCalled();
    expect(deps.create).not.toHaveBeenCalled();
  });
  it("handles approved preflight without auth, rejects other origins and methods", async () => {
    const res = await handler(
      new Request("https://api.example.test", {
        method: "OPTIONS",
        headers: { Origin: deps.allowedOrigins[0] },
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(deps.allowedOrigins[0]);
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain("idempotency-key");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(deps.verifyUser).not.toHaveBeenCalled();
    expect((await post(input, { Origin: "https://evil.example.test" })).status).toBe(403);
    expect((await handler(new Request("https://api.example.test"))).status).toBe(405);
  });
  it("enforces 64 KiB with and without Content-Length", async () => {
    expect((await post({ ...input, name: "x".repeat(65536) })).status).toBe(413);
    expect((await post(input, { "Content-Length": "65537" })).status).toBe(413);
    expect(deps.create).not.toHaveBeenCalled();
  });
  it("uses shared limiter dependency and Retry-After when provided", async () => {
    const rateLimit = vi.fn().mockResolvedValue({ allowed: false, retryAfter: 12 });
    const limited = createDistributionHandler({ ...deps, rateLimit });
    const response = await limited(
      new Request("https://api.example.test", {
        method: "POST",
        headers: { Authorization: "Bearer session" },
      }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("12");
    expect(rateLimit).toHaveBeenCalledWith(actor);
  });
  it("does not expose errors or claim a network exception means rollback", async () => {
    deps.create.mockRejectedValue(new Error("secret SQL password"));
    const response = await post();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret");
    deps.create.mockResolvedValue({
      data: { ...receipt, round: { ...receipt.round, status: "active" } },
      error: null,
    });
    expect((await post()).status).toBe(500);
  });
  it.each(["AL400", "AL403", "40P01", "PGRST002"])(
    "maps stable database codes (%s)",
    async (code) => {
      deps.create.mockResolvedValue({ data: null, error: { code, message: "secret SQL" } });
      const res = await post();
      expect(res.status).toBe({ AL400: 400, AL403: 403, "40P01": 503, PGRST002: 503 }[code]);
      expect(await res.text()).not.toContain("secret");
    },
  );
});
describe("shared validation and defensive errors", () => {
  it("counts Unicode code points and normalizes Unicode whitespace consistently", () => {
    expect(validRoundName("😀 ")).toBe(false);
    expect(validRoundName("😀😀")).toBe(true);
    expect(validRoundName("😀".repeat(150))).toBe(true);
    expect(validRoundName("😀".repeat(151))).toBe(false);
    expect(
      parseCreationInput({
        ...input,
        name: "\u00a0Winter\u2003aid\ufeff",
        distribution_date: "2024-02-29",
      })?.name,
    ).toBe("Winter aid");
  });
  it.each(["not_found", "household_inactive", "household_duplicate"])(
    "exposes only requested ID and allowlisted reason (%s)",
    (reason) => {
      const res = databaseFailure(
        {
          code: "AL409",
          details: JSON.stringify({
            reason: "households_not_eligible",
            rejected: [{ beneficiary_id: id, reason, phone: "secret" }],
          }),
        },
        [id],
      );
      expect(res).toEqual({
        status: 409,
        error: {
          code: "HOUSEHOLDS_NOT_ELIGIBLE",
          message: "Some households cannot be assigned.",
          details: { rejected: [{ beneficiary_id: id, reason }] },
        },
      });
    },
  );
  it.each([
    "broken",
    "{}",
    JSON.stringify({
      reason: "households_not_eligible",
      rejected: [{ beneficiary_id: id, reason: "pickup_exists" }],
    }),
    JSON.stringify({
      reason: "households_not_eligible",
      rejected: [{ beneficiary_id: actor, reason: "not_found" }],
    }),
  ])("fails closed for malformed or unapproved details (%s)", (details) => {
    expect(databaseFailure({ code: "AL409", details }, [id]).error.code).toBe("INTERNAL");
  });
  it("maps idempotency conflict and validates assignment identities/counts", () => {
    expect(
      databaseFailure({ code: "AL409", details: '{"reason":"idempotency_key_reused"}' }, []).error
        .code,
    ).toBe("IDEMPOTENCY_KEY_REUSED");
    const assigned = {
      ...receipt,
      added_count: 1,
      assignments: [
        { id: actor, round_id: id, beneficiary_id: key, assigned_at: "2026-12-05T10:00:00Z" },
      ],
      stats: { assigned: 1, completed: 0, pending: 1 },
    };
    expect(parseCreateReceipt(assigned)).toEqual(assigned);
    expect(parseCreateReceipt({ ...assigned, added_count: 2 })).toBeNull();
  });
});
