// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAssignmentHandler,
  assignmentDatabaseFailure,
  type AssignmentDependencies,
} from "../../supabase/functions/manage-round-assignment/handler";
import {
  parseAssignmentInput,
  parseAssignReceipt,
} from "../../supabase/functions/_shared/round-assignment";

const actor = "10000000-0000-4000-8000-000000000001",
  roundId = "20000000-0000-4000-8000-000000000001",
  id = "30000000-0000-4000-8000-000000000001";
const input = { action: "assign" as const, round_id: roundId, beneficiary_ids: [id] };
const receipt = {
  round: { id: roundId, name: "Winter aid", distribution_date: "2026-12-10", status: "active" },
  added_count: 1,
  already_assigned_count: 0,
  rejected_count: 0,
  assignments: [
    { id: actor, round_id: roundId, beneficiary_id: id, assigned_at: "2026-12-06T10:00:00Z" },
  ],
  stats: { assigned: 10, completed: 3, pending: 7 },
};
const deps = {
  verifyUser: vi.fn<AssignmentDependencies["verifyUser"]>(),
  findStaff: vi.fn<AssignmentDependencies["findStaff"]>(),
  assign: vi.fn<AssignmentDependencies["assign"]>(),
  allowedOrigins: ["https://app.example.test"],
};
const handler = createAssignmentHandler(deps);
const post = (body: unknown = input, headers: Record<string, string> = {}) =>
  handler(
    new Request("https://api.example.test", {
      method: "POST",
      headers: {
        Authorization: "Bearer synthetic-session",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
beforeEach(() => {
  vi.resetAllMocks();
  deps.verifyUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
  deps.findStaff.mockResolvedValue({ data: { role: "coordinator" }, error: null });
  deps.assign.mockResolvedValue({ data: receipt, error: null });
});
describe("protected API-08 assignment", () => {
  it.each(["planned", "active"])(
    "assigns to a %s round with exact identities/totals and session actor",
    async (status) => {
      deps.assign.mockResolvedValue({
        data: { ...receipt, round: { ...receipt.round, status } },
        error: null,
      });
      const response = await post({ ...input, beneficiary_ids: [id, id.toUpperCase()] });
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({
        success: true,
        data: { ...receipt, round: { ...receipt.round, status } },
      });
      expect(deps.assign).toHaveBeenCalledExactlyOnceWith({
        p_round_id: roundId,
        p_beneficiary_ids: [id],
        p_actor: actor,
      });
    },
  );
  it("returns collectible pending totals without dropping historical assignments", async () => {
    const corrected = { ...receipt, stats: { assigned: 10, completed: 3, pending: 5 } };
    deps.assign.mockResolvedValueOnce({ data: corrected, error: null });
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: corrected });
  });
  it("reports existing assignment as no-op and preserves pickup totals", async () => {
    deps.assign.mockResolvedValue({
      data: { ...receipt, assignments: [], added_count: 0, already_assigned_count: 1 },
      error: null,
    });
    const response = await post();
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({
      added_count: 0,
      already_assigned_count: 1,
      stats: receipt.stats,
    });
  });
  it.each([
    null,
    [],
    {},
    { ...input, action: "remove" },
    { ...input, action: "activate" },
    { ...input, round_id: null },
    { ...input, round_id: "demo-round" },
    { action: "assign", round_id: roundId },
    { ...input, beneficiary_ids: null },
    { ...input, beneficiary_ids: [] },
    { ...input, beneficiary_ids: [null] },
    { ...input, beneficiary_ids: ["bad"] },
    { ...input, beneficiary_ids: [[id]] },
    { ...input, beneficiary_ids: Array(1001).fill(id) },
    { ...input, actor },
    { ...input, role: "coordinator" },
    { ...input, eligible: true },
    { ...input, status: "active" },
    { ...input, assigned_at: "2026-12-10" },
    { ...input, count: 1 },
  ])("rejects malformed, oversized, unsupported or extra fields (%#)", async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(deps.assign).not.toHaveBeenCalled();
  });
  it("does not require or use creation idempotency keys", async () => {
    expect((await post(input, { "Idempotency-Key": "irrelevant" })).status).toBe(200);
    expect(deps.assign.mock.calls[0][0]).not.toHaveProperty("p_idempotency_key");
  });
  it.each(["", "Basic token", "Bearer first second"])(
    "rejects missing/malformed bearer sessions (%s)",
    async (Authorization) => {
      const response = await post(input, { Authorization });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        success: false,
        error: { code: "SIGN_IN_REQUIRED" },
      });
      expect(deps.assign).not.toHaveBeenCalled();
      expect(deps.verifyUser).not.toHaveBeenCalled();
    },
  );
  it.each([401, 403])("rejects invalid or expired sessions (%i)", async (status) => {
    deps.verifyUser.mockResolvedValue({ data: { user: null }, error: { status } });
    expect((await post()).status).toBe(401);
    expect(deps.findStaff).not.toHaveBeenCalled();
    expect(deps.assign).not.toHaveBeenCalled();
  });
  it.each([null, "volunteer"])("rejects missing staff profile / volunteer (%s)", async (role) => {
    deps.findStaff.mockResolvedValue({ data: role ? { role } : null, error: null });
    const response = await post();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(deps.assign).not.toHaveBeenCalled();
  });
  it("maps auth/profile service failures without exposing diagnostics", async () => {
    deps.verifyUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 503 } });
    expect((await post()).status).toBe(503);
    deps.findStaff.mockResolvedValueOnce({ data: null, error: "secret" });
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("secret");
  });
  it("uses approved CORS, preflight without business work and POST-only routing", async () => {
    const response = await handler(
      new Request("https://api.example.test", {
        method: "OPTIONS",
        headers: { Origin: deps.allowedOrigins[0] },
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(deps.allowedOrigins[0]);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(deps.verifyUser).not.toHaveBeenCalled();
    expect((await handler(new Request("https://api.example.test"))).status).toBe(405);
    expect((await post(input, { Origin: "https://evil.example.test" })).status).toBe(403);
  });
  it("enforces JSON and actual 64 KiB byte bounds", async () => {
    expect((await post(input, { "Content-Type": "text/plain" })).status).toBe(400);
    expect((await post({ ...input, extra: "😀".repeat(20000) })).status).toBe(413);
    expect((await post(input, { "Content-Length": "65537" })).status).toBe(413);
    const malformed = await handler(
      new Request("https://api.example.test", {
        method: "POST",
        headers: { Authorization: "Bearer session", "Content-Type": "application/json" },
        body: "{",
      }),
    );
    expect(malformed.status).toBe(400);
    expect(deps.assign).not.toHaveBeenCalled();
  });
  it("returns shared throttle feedback when a durable limiter is supplied", async () => {
    const limited = createAssignmentHandler({
      ...deps,
      rateLimit: async () => ({ allowed: false, retryAfter: 9.1 }),
    });
    const response = await limited(
      new Request("https://api.example.test", {
        method: "POST",
        headers: { Authorization: "Bearer session" },
      }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("10");
    expect(deps.assign).not.toHaveBeenCalled();
  });
  it.each([
    ["AL400", 400, "INVALID_INPUT"],
    ["AL403", 403, "FORBIDDEN"],
    ["AL404", 404, "ROUND_NOT_FOUND"],
    ["40P01", 503, "SERVICE_UNAVAILABLE"],
    ["PGRST002", 503, "SERVICE_UNAVAILABLE"],
  ])("maps database code %s", async (code, status, expected) => {
    deps.assign.mockResolvedValue({ data: null, error: { code, message: "SQL secret" } });
    const res = await post();
    expect(res.status).toBe(status);
    expect((await res.json()).error).toMatchObject({ code: expected });
  });
  it("fails safely for invalid receipts, unknown SQL errors and thrown transport failures", async () => {
    deps.assign
      .mockResolvedValueOnce({ data: { ...receipt, added_count: 5 }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "42501", details: "secret" } })
      .mockRejectedValueOnce(new Error("secret"));
    expect((await post()).status).toBe(500);
    const res = await post();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret");
    expect((await post()).status).toBe(503);
    expect(deps.assign).toHaveBeenCalledTimes(3); // Exactly once per explicit request; no retry.
  });
});
describe("assignment receipt and defensive errors", () => {
  it("canonicalizes ID sets, validates counts and rejects extraneous replay envelopes", () => {
    expect(parseAssignmentInput({ ...input, beneficiary_ids: [id, id] })).toEqual(input);
    expect(parseAssignReceipt(receipt, input)).toEqual(receipt);
    for (const invalid of [
      { ...receipt, replayed: false },
      { ...receipt, round: { ...receipt.round, status: "completed" } },
      { ...receipt, stats: { assigned: 10, completed: 4, pending: 7 } },
      { ...receipt, already_assigned_count: 1 },
      { ...receipt, assignments: [{ ...receipt.assignments[0], beneficiary_id: actor }] },
    ])
      expect(parseAssignReceipt(invalid, input)).toBeNull();
  });
  it.each(["not_found", "household_inactive", "household_duplicate"])(
    "allowlists eligibility rejection %s",
    (reason) => {
      const result = assignmentDatabaseFailure(
        {
          code: "AL409",
          details: JSON.stringify({
            reason: "households_not_eligible",
            rejected: [{ beneficiary_id: id, reason, phone: "secret" }],
          }),
        },
        [id],
      );
      expect(result.status).toBe(409);
      expect(result.error.details?.rejected).toEqual([{ beneficiary_id: id, reason }]);
    },
  );
  it.each([
    "bad",
    "{}",
    '{"reason":"idempotency_key_reused"}',
    JSON.stringify({
      reason: "households_not_eligible",
      rejected: [{ beneficiary_id: actor, reason: "not_found" }],
    }),
    JSON.stringify({
      reason: "households_not_eligible",
      rejected: [{ beneficiary_id: id, reason: "pickup_exists" }],
    }),
  ])("fails closed for malformed or unrelated SQL detail (%s)", (details) => {
    expect(assignmentDatabaseFailure({ code: "AL409", details }, [id]).error.code).toBe("INTERNAL");
  });
  it("maps completed/cancelled restriction conflicts", () => {
    expect(
      assignmentDatabaseFailure({ code: "AL409", details: '{"reason":"round_not_assignable"}' }, [
        id,
      ]),
    ).toMatchObject({ status: 409, error: { code: "ROUND_NOT_ASSIGNABLE" } });
  });
});
