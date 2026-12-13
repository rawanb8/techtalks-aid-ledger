// @vitest-environment node
// AID-204/205: verify-pickup and pickup-status handlers. Every response is also
// fed to the scanner's own parser (parsePickupResponse), so backend and
// frontend are proven to agree on status codes and exact envelopes.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createVerifyPickupHandler,
  type VerifyPickupDependencies,
} from "../../supabase/functions/verify-pickup/handler";
import {
  createPickupStatusHandler,
  type PickupStatusDependencies,
} from "../../supabase/functions/pickup-status/handler";
import { parsePickupInput, toInstant } from "../../supabase/functions/_shared/pickup";
import { parsePickupResponse, type PickupMode } from "../../src/features/pickups/pickup-api";

const actor = "10000000-0000-4000-8000-000000000001";
const round = "20000000-0000-4000-8000-000000000001";
const token = "30000000-0000-4000-8000-000000000001";
const pickupId = "40000000-0000-4000-8000-000000000001";
const dbTime = "2026-12-13 09:35:00.123456+00";
const isoTime = "2026-12-13T09:35:00.123Z";
const origin = "https://app.example.test";

const verifyDeps = {
  allowedOrigins: [origin],
  verifyUser: vi.fn<VerifyPickupDependencies["verifyUser"]>(),
  findStaff: vi.fn<VerifyPickupDependencies["findStaff"]>(),
  rateLimit: vi.fn<VerifyPickupDependencies["rateLimit"]>(),
  verify: vi.fn<VerifyPickupDependencies["verify"]>(),
};
const statusDeps = {
  allowedOrigins: [origin],
  verifyUser: vi.fn<PickupStatusDependencies["verifyUser"]>(),
  findStaff: vi.fn<PickupStatusDependencies["findStaff"]>(),
  rateLimit: vi.fn<PickupStatusDependencies["rateLimit"]>(),
  readStatus: vi.fn<PickupStatusDependencies["readStatus"]>(),
};
const verify = createVerifyPickupHandler(verifyDeps);
const status = createPickupStatusHandler(statusDeps);

function request(body: unknown, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new Request("https://api.example.test", {
    method: init.method ?? "POST",
    headers: {
      Authorization: "Bearer synthetic-session",
      "Content-Type": "application/json",
      ...init.headers,
    },
    ...(init.method && init.method !== "POST"
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
const check = (extra: Record<string, unknown> = {}) => ({
  qr_token: token,
  round_id: round,
  confirm: false,
  ...extra,
});

/** Runs a response through the real scanner parser. */
async function asScanner(mode: PickupMode, response: Response) {
  const body = await response.clone().json();
  return parsePickupResponse(
    mode,
    round,
    response.status,
    body,
    response.headers.get("Retry-After"),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const deps of [verifyDeps, statusDeps]) {
    deps.verifyUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
    deps.findStaff.mockResolvedValue({ data: { role: "volunteer" }, error: null });
    deps.rateLimit.mockResolvedValue({ data: { allowed: true, retry_after: 0 }, error: null });
  }
});

describe("verify-pickup: successful check and confirm", () => {
  it("check returns exactly the eligible preview and the scanner accepts it", async () => {
    verifyDeps.verify.mockResolvedValue({
      data: {
        result: "eligible",
        round_id: round,
        household: { family_name: "Test Haddad", area: "Saida" },
      },
      error: null,
    });
    const response = await verify(request(check()));
    expect(response.status).toBe(200);
    expect(await response.clone().json()).toEqual({
      success: true,
      data: {
        status: "eligible",
        round_id: round,
        household: { family_name: "Test Haddad", area: "Saida" },
      },
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await asScanner("check", response)).toEqual({
      kind: "eligible",
      familyName: "Test Haddad",
      area: "Saida",
    });
    expect(verifyDeps.verify).toHaveBeenCalledWith({
      p_qr_token: token,
      p_round_id: round,
      p_verifier: actor,
      p_confirm: false,
    });
    expect(verifyDeps.rateLimit).toHaveBeenCalledWith(actor, "check");
  });

  it("confirm returns 201 with an ISO instant and the scanner records it", async () => {
    verifyDeps.verify.mockResolvedValue({
      data: { result: "completed", pickup_id: pickupId, picked_up_at: dbTime },
      error: null,
    });
    const response = await verify(request(check({ confirm: true })));
    expect(response.status).toBe(201);
    expect(await response.clone().json()).toEqual({
      success: true,
      data: { status: "completed", pickup_id: pickupId, picked_up_at: isoTime },
    });
    expect(await asScanner("confirm", response)).toEqual({ kind: "recorded", pickedUpAt: isoTime });
    expect(verifyDeps.rateLimit).toHaveBeenCalledWith(actor, "confirm");
    expect(verifyDeps.verify.mock.calls[0][0].p_confirm).toBe(true);
  });

  it("uses the verified session user as verifier, never anything from the body", async () => {
    verifyDeps.verify.mockResolvedValue({ data: { result: "not_found" }, error: null });
    const response = await verify(request(check({ verified_by: pickupId })));
    expect(response.status).toBe(400);
    expect(verifyDeps.verify).not.toHaveBeenCalled();
  });

  it("normalizes uppercase UUIDs before calling the database", async () => {
    verifyDeps.verify.mockResolvedValue({ data: { result: "not_found" }, error: null });
    await verify(
      request({ qr_token: token.toUpperCase(), round_id: round.toUpperCase(), confirm: false }),
    );
    expect(verifyDeps.verify.mock.calls[0][0]).toMatchObject({
      p_qr_token: token,
      p_round_id: round,
    });
  });
});

describe("verify-pickup: every database outcome maps to the contract", () => {
  it.each([
    ["not_found", 404, "NOT_FOUND"],
    ["round_inactive", 409, "ROUND_INACTIVE"],
    ["not_assigned", 409, "NOT_ASSIGNED"],
    ["ineligible", 409, "INELIGIBLE"],
  ] as const)("%s → %i %s, accepted by the scanner, no details", async (result, http, code) => {
    verifyDeps.verify.mockResolvedValue({ data: { result }, error: null });
    for (const confirm of [false, true]) {
      const response = await verify(request(check({ confirm })));
      expect(response.status).toBe(http);
      const body = await response.clone().json();
      expect(body).toEqual({ success: false, error: { code, message: expect.any(String) } });
      expect(await asScanner(confirm ? "confirm" : "check", response)).toEqual({
        kind: "rejected",
        code,
      });
    }
  });

  it("already_collected → 409 with only the stored time, for check and confirm", async () => {
    verifyDeps.verify.mockResolvedValue({
      data: { result: "already_collected", picked_up_at: dbTime },
      error: null,
    });
    for (const confirm of [false, true]) {
      const response = await verify(request(check({ confirm })));
      expect(response.status).toBe(409);
      expect(await response.clone().json()).toEqual({
        success: false,
        error: {
          code: "ALREADY_COLLECTED",
          message: "Aid already collected for this round.",
          details: { picked_up_at: isoTime },
        },
      });
      expect(await asScanner(confirm ? "confirm" : "check", response)).toEqual({
        kind: "rejected",
        code: "ALREADY_COLLECTED",
        pickedUpAt: isoTime,
      });
    }
  });

  it.each([
    ["AL400", 400, "INVALID_INPUT"],
    ["AL403", 403, "FORBIDDEN"],
    ["XX000", 500, "REQUEST_FAILED"],
    ["PGRST202", 500, "REQUEST_FAILED"],
  ])("database error %s → %i %s without leaking SQL details", async (sqlCode, http, code) => {
    verifyDeps.verify.mockResolvedValue({
      data: null,
      error: { code: sqlCode, message: "relation secret_table does not exist", details: "x" },
    });
    const response = await verify(request(check()));
    expect(response.status).toBe(http);
    const text = await response.clone().text();
    expect(text).not.toContain("secret_table");
    expect(text).not.toContain(sqlCode);
    expect(JSON.parse(text).error.code).toBe(code);
  });

  it.each([
    [{ result: "eligible", round_id: round, household: { family_name: "X", area: "Y" } }, true],
    [{ result: "completed", pickup_id: pickupId, picked_up_at: dbTime }, false],
    [{ result: "eligible", round_id: pickupId, household: { family_name: "X", area: "Y" } }, false],
    [{ result: "eligible", round_id: round, household: { family_name: " ", area: "Y" } }, false],
    [{ result: "completed", pickup_id: "nope", picked_up_at: dbTime }, true],
    [{ result: "completed", pickup_id: pickupId, picked_up_at: "yesterday" }, true],
    [{ result: "already_collected" }, false],
    [{ result: "something_new" }, false],
    [null, false],
  ])("unexpected or mismatched result %j (confirm=%s) is a safe 500", async (data, confirm) => {
    verifyDeps.verify.mockResolvedValue({ data, error: null });
    const response = await verify(request(check({ confirm })));
    expect(response.status).toBe(500);
    expect((await response.json()).error.code).toBe("REQUEST_FAILED");
  });

  it("a thrown database call becomes 503 and the scanner treats confirm as unknown", async () => {
    verifyDeps.verify.mockRejectedValue(new Error("network"));
    const response = await verify(request(check({ confirm: true })));
    expect(response.status).toBe(503);
    expect(await asScanner("confirm", response)).toEqual({ kind: "unknown" });
  });
});

describe("verify-pickup: request validation and access", () => {
  it.each([
    ["missing confirm", { qr_token: token, round_id: round }],
    ["string confirm", check({ confirm: "false" })],
    ["null confirm", check({ confirm: null })],
    ["unknown field", check({ household: "x" })],
    ["bad token", check({ qr_token: "aidledger:v1:" + token })],
    ["bad round", check({ round_id: "1" })],
    ["array body", [check()]],
  ])("%s → 400 before rate limiting or database", async (_label, body) => {
    const response = await verify(request(body));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_INPUT");
    expect(verifyDeps.rateLimit).not.toHaveBeenCalled();
    expect(verifyDeps.verify).not.toHaveBeenCalled();
  });

  it("malformed JSON and wrong content type → 400", async () => {
    expect((await verify(request("{not json"))).status).toBe(400);
    expect(
      (await verify(request(check(), { headers: { "Content-Type": "text/plain" } }))).status,
    ).toBe(400);
    expect(verifyDeps.verify).not.toHaveBeenCalled();
  });

  it("missing or invalid session → 401, auth outage → 503", async () => {
    const noToken = await verify(
      new Request("https://api.example.test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(check()),
      }),
    );
    expect(noToken.status).toBe(401);
    verifyDeps.verifyUser.mockResolvedValue({ data: { user: null }, error: { status: 401 } });
    expect((await verify(request(check()))).status).toBe(401);
    verifyDeps.verifyUser.mockResolvedValue({ data: { user: null }, error: { status: 500 } });
    expect((await verify(request(check()))).status).toBe(503);
    expect(verifyDeps.verify).not.toHaveBeenCalled();
  });

  it.each([null, { role: "admin" }, { role: "" }])(
    "no staff profile or unknown role %j → 403",
    async (data) => {
      verifyDeps.findStaff.mockResolvedValue({ data, error: null });
      const response = await verify(request(check()));
      expect(response.status).toBe(403);
      expect(verifyDeps.verify).not.toHaveBeenCalled();
    },
  );

  it("coordinators are allowed too", async () => {
    verifyDeps.findStaff.mockResolvedValue({ data: { role: "coordinator" }, error: null });
    verifyDeps.verify.mockResolvedValue({ data: { result: "not_assigned" }, error: null });
    expect((await verify(request(check()))).status).toBe(409);
  });

  it("rate limited → 429 with Retry-After, before the database operation", async () => {
    verifyDeps.rateLimit.mockResolvedValue({
      data: { allowed: false, retry_after: 17 },
      error: null,
    });
    const response = await verify(request(check({ confirm: true })));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("17");
    expect(await asScanner("confirm", response)).toEqual({
      kind: "rejected",
      code: "RATE_LIMITED",
      retryAfter: 17,
    });
    expect(verifyDeps.verify).not.toHaveBeenCalled();
  });

  it("a limiter that cannot decide → 503 without starting the operation", async () => {
    verifyDeps.rateLimit.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect((await verify(request(check()))).status).toBe(503);
    verifyDeps.rateLimit.mockResolvedValue({ data: { allowed: "yes" }, error: null });
    expect((await verify(request(check()))).status).toBe(503);
    expect(verifyDeps.verify).not.toHaveBeenCalled();
  });

  it("CORS: preflight 204, unknown origin 403, other methods 405", async () => {
    const preflight = await verify(
      request(null, { method: "OPTIONS", headers: { Origin: origin } }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(preflight.headers.get("Access-Control-Expose-Headers")).toBe("Retry-After");
    const foreign = await verify(request(check(), { headers: { Origin: "https://evil.example" } }));
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const get = await verify(request(null, { method: "GET" }));
    expect(get.status).toBe(405);
    expect(get.headers.get("Allow")).toBe("POST, OPTIONS");
    expect(verifyDeps.verifyUser).not.toHaveBeenCalled();
  });
});

describe("pickup-status: read-only reconciliation", () => {
  const lookup = { qr_token: token, round_id: round };

  it("pending and completed are accepted by the scanner", async () => {
    statusDeps.readStatus.mockResolvedValue({ data: { result: "pending" }, error: null });
    let response = await status(request(lookup));
    expect(response.status).toBe(200);
    expect(await response.clone().json()).toEqual({ success: true, data: { status: "pending" } });
    expect(await asScanner("status", response)).toEqual({ kind: "pending" });

    statusDeps.readStatus.mockResolvedValue({
      data: { result: "completed", picked_up_at: dbTime },
      error: null,
    });
    response = await status(request(lookup));
    expect(await response.clone().json()).toEqual({
      success: true,
      data: { status: "completed", picked_up_at: isoTime },
    });
    expect(await asScanner("status", response)).toEqual({ kind: "stored", pickedUpAt: isoTime });
    expect(statusDeps.readStatus).toHaveBeenLastCalledWith({
      p_qr_token: token,
      p_round_id: round,
      p_actor: actor,
    });
    expect(statusDeps.rateLimit).toHaveBeenCalledWith(actor, "status");
  });

  it.each([
    ["status_unavailable", "STATUS_UNAVAILABLE"],
    ["not_found", "NOT_FOUND"],
  ])("%s → 404 %s", async (result, code) => {
    statusDeps.readStatus.mockResolvedValue({ data: { result }, error: null });
    const response = await status(request(lookup));
    expect(response.status).toBe(404);
    expect(await asScanner("status", response)).toEqual({ kind: "rejected", code });
  });

  it("rejects confirm and any extra field (it can never write)", async () => {
    for (const body of [
      { ...lookup, confirm: true },
      { ...lookup, confirm: false },
    ]) {
      expect((await status(request(body))).status).toBe(400);
    }
    expect(statusDeps.readStatus).not.toHaveBeenCalled();
  });

  it("never returns household fields even if the database sent them", async () => {
    statusDeps.readStatus.mockResolvedValue({
      data: { result: "completed", picked_up_at: dbTime, family_name: "Leak", verified_by: actor },
      error: null,
    });
    const text = await (await status(request(lookup))).text();
    expect(text).not.toContain("Leak");
    expect(text).not.toContain(actor);
  });
});

describe("shared helpers", () => {
  it("parsePickupInput requires exact keys", () => {
    expect(parsePickupInput({ qr_token: token, round_id: round, confirm: true }, true)).toEqual({
      qr_token: token,
      round_id: round,
      confirm: true,
    });
    expect(parsePickupInput({ qr_token: token, round_id: round }, false)).toEqual({
      qr_token: token,
      round_id: round,
    });
    expect(parsePickupInput({ qr_token: token, round_id: round }, true)).toBeNull();
  });

  it("toInstant converts Postgres timestamps to ISO UTC and rejects junk", () => {
    expect(toInstant(dbTime)).toBe(isoTime);
    expect(toInstant("2026-12-13T11:35:00+02:00")).toBe("2026-12-13T09:35:00.000Z");
    expect(toInstant("not a time")).toBeNull();
    expect(toInstant(42)).toBeNull();
  });
});
