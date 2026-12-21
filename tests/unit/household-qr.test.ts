// @vitest-environment node
// AID-226 (coordinator-only single-household QR retrieval) and AID-229 (shared
// origin rule). Every handler response is also fed through the frontend parser,
// so the backend and client contracts cannot drift. Synthetic data only.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createHouseholdQrHandler,
  HOUSEHOLD_QR_BODY_LIMIT,
  householdQrErrors as serverErrors,
  type HouseholdQrDependencies,
} from "../../supabase/functions/household-qr/handler";
import { originPolicy, parseAllowedOrigins } from "../../supabase/functions/_shared/origin-policy";
import { createRegistrationHandler } from "../../supabase/functions/register-beneficiary/handler";
import {
  householdQrErrors as clientErrors,
  parseHouseholdQrResponse,
  type HouseholdQrOutcome,
} from "../../src/features/beneficiaries/household-qr-api";

const coordinator = "a2540000-0000-4000-8000-000000000001";
const household = "b2540000-0000-4000-8000-000000000001";
const token = "c2540000-0000-4000-8000-000000000001";
const APP = "https://app.example.test";
const card = {
  beneficiary_id: household,
  family_name: "Synthetic Haddad",
  area: "Saida",
  status: "active",
  qr_token: token,
};

function makeDeps() {
  return {
    allowedOrigins: [APP],
    verifyUser: vi.fn<HouseholdQrDependencies["verifyUser"]>(async (bearer: string) =>
      bearer === "valid"
        ? { data: { user: { id: coordinator } }, error: null }
        : { data: { user: null }, error: { status: 401 } },
    ),
    findStaff: vi.fn<HouseholdQrDependencies["findStaff"]>(async () => ({
      data: { role: "coordinator" },
      error: null,
    })),
    rateLimit: vi.fn<HouseholdQrDependencies["rateLimit"]>(async () => ({
      allowed: true,
      retryAfter: 0,
    })),
    retrieve: vi.fn<HouseholdQrDependencies["retrieve"]>(async () => ({
      data: card,
      error: null,
    })),
    log: vi.fn<(line: string) => void>(),
  };
}
let deps: ReturnType<typeof makeDeps>;
beforeEach(() => {
  deps = makeDeps();
});

async function call(
  body: unknown = { beneficiary_id: household },
  init: {
    method?: string;
    bearer?: string | null;
    origin?: string | null;
    contentType?: string;
    raw?: string;
  } = {},
): Promise<{ response: Response; json: unknown; outcome: HouseholdQrOutcome }> {
  const headers = new Headers();
  if (init.bearer !== null) headers.set("Authorization", `Bearer ${init.bearer ?? "valid"}`);
  if (init.origin !== null) headers.set("Origin", init.origin ?? APP);
  headers.set("Content-Type", init.contentType ?? "application/json");
  const method = init.method ?? "POST";
  const response = await createHouseholdQrHandler(deps)(
    new Request("https://api.example.test/functions/v1/household-qr", {
      method,
      headers,
      body: method === "POST" ? (init.raw ?? JSON.stringify(body)) : undefined,
    }),
  );
  const json = response.status === 204 ? null : await response.clone().json();
  return {
    response,
    json,
    outcome: parseHouseholdQrResponse(
      household,
      response.status,
      json,
      response.headers.get("Retry-After"),
    ),
  };
}

describe("household-qr: success", () => {
  it("returns one card to a coordinator, with the session user as actor", async () => {
    const { response, json, outcome } = await call();
    expect(response.status).toBe(200);
    expect(json).toEqual({ success: true, data: card });
    expect(outcome).toEqual({
      kind: "card",
      card: {
        beneficiaryId: household,
        familyName: "Synthetic Haddad",
        area: "Saida",
        status: "active",
        qrToken: token,
      },
    });
    expect(deps.retrieve).toHaveBeenCalledExactlyOnceWith({
      p_beneficiary_id: household,
      p_actor: coordinator,
    });
    expect(deps.rateLimit).toHaveBeenCalledWith(coordinator);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBe(APP);
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("normalises an upper-case household id", async () => {
    const { response } = await call({ beneficiary_id: household.toUpperCase() });
    expect(response.status).toBe(200);
    expect(deps.retrieve).toHaveBeenCalledWith({
      p_beneficiary_id: household,
      p_actor: coordinator,
    });
  });
});

describe("household-qr: who may call", () => {
  it.each([
    ["volunteer", { data: { role: "volunteer" }, error: null }],
    ["no staff profile", { data: null, error: null }],
  ])("refuses a %s with 403 before any retrieval or quota", async (_label, staff) => {
    deps.findStaff.mockResolvedValueOnce(staff);
    const { response, outcome } = await call();
    expect(response.status).toBe(403);
    expect(outcome).toEqual({ kind: "rejected", code: "FORBIDDEN" });
    expect(deps.rateLimit).not.toHaveBeenCalled();
    expect(deps.retrieve).not.toHaveBeenCalled();
  });

  it("requires a valid session", async () => {
    expect((await call(undefined, { bearer: null })).outcome).toEqual({
      kind: "rejected",
      code: "SIGN_IN_REQUIRED",
    });
    expect((await call(undefined, { bearer: "forged" })).response.status).toBe(401);
    expect(deps.retrieve).not.toHaveBeenCalled();
  });

  it("answers 503 when Auth or the staff lookup is down", async () => {
    deps.verifyUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 500 } });
    expect((await call()).response.status).toBe(503);
    deps.findStaff.mockResolvedValueOnce({ data: null, error: { code: "57014" } });
    expect((await call()).response.status).toBe(503);
    expect(deps.retrieve).not.toHaveBeenCalled();
  });

  it("uses the database's AL403 as a second line of defence", async () => {
    deps.retrieve.mockResolvedValueOnce({ data: null, error: { code: "AL403" } });
    expect((await call()).outcome).toEqual({ kind: "rejected", code: "FORBIDDEN" });
  });
});

describe("household-qr: no bulk retrieval", () => {
  it("refuses over quota with Retry-After and does no work", async () => {
    deps.rateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 25 });
    const { response, outcome } = await call();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("25");
    expect(response.headers.get("access-control-expose-headers")).toBe("Retry-After");
    expect(outcome).toEqual({ kind: "rejected", code: "RATE_LIMITED", retryAfter: 25 });
    expect(deps.retrieve).not.toHaveBeenCalled();
  });

  it("fails closed when the quota cannot be checked", async () => {
    deps.rateLimit.mockRejectedValueOnce(new Error("rate limiter unavailable"));
    expect((await call()).response.status).toBe(503);
    expect(deps.retrieve).not.toHaveBeenCalled();
  });

  it.each([
    ["a list of ids", { beneficiary_id: [household] }],
    ["extra fields", { beneficiary_id: household, all: true }],
    ["no id", {}],
    ["a non-uuid", { beneficiary_id: "*" }],
    ["an array body", [household]],
  ])("accepts exactly one household id (refuses %s)", async (_label, body) => {
    const { response, outcome } = await call(body);
    expect(response.status).toBe(400);
    expect(outcome).toEqual({ kind: "rejected", code: "INVALID_INPUT" });
    expect(deps.retrieve).not.toHaveBeenCalled();
  });

  it("rejects oversized bodies, invalid JSON and non-JSON content types", async () => {
    const big = await call(undefined, {
      raw: JSON.stringify({ beneficiary_id: household, pad: "x".repeat(HOUSEHOLD_QR_BODY_LIMIT) }),
    });
    expect(big.response.status).toBe(413);
    expect((await call(undefined, { raw: "{" })).response.status).toBe(400);
    expect((await call(undefined, { contentType: "text/plain" })).response.status).toBe(400);
    expect(deps.retrieve).not.toHaveBeenCalled();
  });
});

describe("household-qr: database outcomes", () => {
  it.each([
    ["AL404", 404, "NOT_FOUND"],
    ["AL400", 400, "INVALID_INPUT"],
  ])("maps %s to %i", async (code, status, outcomeCode) => {
    deps.retrieve.mockResolvedValueOnce({ data: null, error: { code } });
    const { response, outcome } = await call();
    expect(response.status).toBe(status);
    expect(outcome).toEqual({ kind: "rejected", code: outcomeCode });
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("hides unknown database errors and logs only a fixed code", async () => {
    deps.retrieve.mockResolvedValueOnce({
      data: null,
      error: { code: "XX000", message: `failing row ${token} Synthetic Haddad`, details: token },
    });
    const { response, json } = await call();
    expect(response.status).toBe(500);
    expect(JSON.stringify(json)).not.toContain(token);
    const line = deps.log.mock.calls[0][0];
    expect(JSON.parse(line)).toMatchObject({
      event: "household_qr",
      outcome: "rpc_failed",
      code: "XX000",
    });
    expect(line).not.toContain(token);
    expect(line).not.toContain("Synthetic Haddad");
  });

  it.each([
    ["a different household", { ...card, beneficiary_id: "b2540000-0000-4000-8000-0000000000ff" }],
    ["a missing token", { ...card, qr_token: null }],
    ["an extra field", { ...card, phone: "+96170000000" }],
    ["an unknown status", { ...card, status: "deleted" }],
    ["a blank name", { ...card, family_name: " " }],
  ])("never returns a malformed card (%s)", async (_label, data) => {
    deps.retrieve.mockResolvedValueOnce({ data, error: null });
    const { response, outcome } = await call();
    expect(response.status).toBe(500);
    expect(outcome).toEqual({ kind: "rejected", code: "REQUEST_FAILED" });
  });

  it("answers 503 when the call throws, without logging the exception", async () => {
    deps.retrieve.mockRejectedValueOnce(new Error(`socket closed ${token}`));
    const { response } = await call();
    expect(response.status).toBe(503);
    expect(deps.log.mock.calls[0][0]).not.toContain(token);
  });
});

describe("household-qr: origins and methods", () => {
  it("refuses an unlisted browser origin before authentication", async () => {
    const { response, outcome } = await call(undefined, { origin: "https://evil.example.test" });
    expect(response.status).toBe(403);
    expect(outcome).toEqual({ kind: "rejected", code: "FORBIDDEN" });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(deps.verifyUser).not.toHaveBeenCalled();
  });

  it("answers preflight from an allowed origin and refuses other methods", async () => {
    const preflight = await call(undefined, { method: "OPTIONS" });
    expect(preflight.response.status).toBe(204);
    expect(preflight.response.headers.get("access-control-allow-origin")).toBe(APP);
    expect(preflight.response.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
    const get = await call(undefined, { method: "GET" });
    expect(get.response.status).toBe(405);
    expect(get.response.headers.get("allow")).toBe("POST, OPTIONS");
    expect(deps.verifyUser).not.toHaveBeenCalled();
  });

  it("refuses every browser origin when ALLOWED_ORIGINS is empty", async () => {
    deps.allowedOrigins = [];
    expect((await call()).response.status).toBe(403);
  });
});

describe("frontend parser contract", () => {
  it("uses the same codes, statuses and messages as the server", () => {
    expect(clientErrors).toEqual(serverErrors);
  });

  it.each([
    ["non-object body", 200, "ok"],
    ["status mismatch", 500, { success: false, error: { code: "NOT_FOUND", message: "x" } }],
    ["unknown code", 400, { success: false, error: { code: "NOPE", message: "x" } }],
    ["extra top-level key", 200, { success: true, data: card, debug: 1 }],
    ["wrong household", 200, { success: true, data: { ...card, beneficiary_id: token } }],
  ])("treats %s as unknown, never as a card", (_label, status, body) => {
    expect(parseHouseholdQrResponse(household, status, body)).toEqual({ kind: "unknown" });
  });

  it("drops an invalid Retry-After value", () => {
    const body = { success: false, error: { code: "RATE_LIMITED", message: "x" } };
    expect(parseHouseholdQrResponse(household, 429, body, "soon")).toEqual({
      kind: "rejected",
      code: "RATE_LIMITED",
    });
  });
});

describe("shared origin rule (AID-229)", () => {
  const req = (origin?: string) =>
    new Request("https://api.example.test", origin ? { headers: { Origin: origin } } : {});

  it("parses ALLOWED_ORIGINS exactly", () => {
    expect(parseAllowedOrigins(" https://a.test, ,https://b.test ")).toEqual([
      "https://a.test",
      "https://b.test",
    ]);
    expect(parseAllowedOrigins(undefined)).toEqual([]);
  });

  it("allows listed origins, refuses others and treats no Origin as a non-browser call", () => {
    expect(originPolicy(req("https://a.test"), ["https://a.test"], "POST").allowed).toBe(true);
    expect(originPolicy(req("https://a.test.evil"), ["https://a.test"], "POST").allowed).toBe(
      false,
    );
    expect(originPolicy(req("https://A.test"), ["https://a.test"], "POST").allowed).toBe(false);
    expect(originPolicy(req("null"), ["https://a.test"], "POST").allowed).toBe(false);
    const none = originPolicy(req(), ["https://a.test"], "POST");
    expect(none.allowed).toBe(true);
    expect(none.headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("is now applied to registration: unlisted origins get 403 and nothing runs", async () => {
    const register = vi.fn();
    const verifyUser = vi.fn();
    const handler = createRegistrationHandler({
      allowedOrigins: [APP],
      verifyUser,
      findStaff: vi.fn(),
      register,
      recover: vi.fn(),
    });
    const response = await handler(
      new Request("https://api.example.test/functions/v1/register-beneficiary", {
        method: "POST",
        headers: { Origin: "https://evil.example.test", Authorization: "Bearer valid" },
        body: "{}",
      }),
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(verifyUser).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    const preflight = await handler(
      new Request("https://api.example.test/functions/v1/register-beneficiary", {
        method: "OPTIONS",
        headers: { Origin: APP },
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(APP);
  });
});
