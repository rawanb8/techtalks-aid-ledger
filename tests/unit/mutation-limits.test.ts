// @vitest-environment node
// AID-225 (safe duplicate-review logging) and AID-228 (bounded request bodies and
// durable per-staff mutation quotas). Synthetic data only.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readBoundedJsonBody } from "../../supabase/functions/_shared/distribution-http";
import {
  durableMutationLimit,
  RateLimitForbidden,
  retryAfterSeconds,
} from "../../supabase/functions/_shared/mutation-rate-limit";
import { logSafeFailure, safeErrorCode } from "../../supabase/functions/_shared/safe-log";
import {
  createReviewDuplicateHandler,
  REVIEW_BODY_LIMIT,
  type ReviewDependencies,
} from "../../supabase/functions/review-duplicate/handler";
import {
  createRegistrationHandler,
  REGISTRATION_BODY_LIMIT,
} from "../../supabase/functions/register-beneficiary/handler";
import { createLifecycleHandler } from "../../supabase/functions/change-beneficiary-status/handler";

const actor = "a2590000-0000-4000-8000-000000000001";
const reviewId = "d2590000-0000-4000-8000-000000000001";
// Synthetic "sensitive" values that must never reach a log line.
const SENSITIVE = [
  "Synthetic Haddad",
  "+96170000000",
  "c2590000-0000-4000-8000-0000000000aa",
  "Saida",
];
const sensitiveError = {
  code: "XX000",
  message: `duplicate key: family_name=${SENSITIVE[0]} phone=${SENSITIVE[1]}`,
  details: `qr_token=${SENSITIVE[2]} area=${SENSITIVE[3]}`,
  hint: "Failing row contains (Synthetic Haddad, +96170000000)",
};

function chunked(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Request("https://example.test", {
    method: "POST",
    headers,
    body: stream,
    // @ts-expect-error Node requires duplex for streamed request bodies.
    duplex: "half",
  });
}

describe("bounded JSON body reader", () => {
  it("accepts a body under the cap", async () => {
    const result = await readBoundedJsonBody(
      new Request("https://example.test", { method: "POST", body: '{"a":1}' }),
      16,
    );
    expect(result).toEqual({ valid: true, body: { a: 1 } });
  });

  it("refuses by declared length before reading", async () => {
    const result = await readBoundedJsonBody(
      new Request("https://example.test", {
        method: "POST",
        headers: { "Content-Length": "17" },
        body: "x".repeat(17),
      }),
      16,
    );
    expect(result).toEqual({ valid: false, status: 413 });
  });

  it("refuses a chunked body without a length once it passes the cap", async () => {
    const enc = new TextEncoder();
    const result = await readBoundedJsonBody(
      chunked([enc.encode('{"a":"'), enc.encode("x".repeat(20)), enc.encode('"}')]),
      16,
    );
    expect(result).toEqual({ valid: false, status: 413 });
  });

  it("rejects invalid JSON and invalid UTF-8 as 400", async () => {
    expect(
      await readBoundedJsonBody(
        new Request("https://example.test", { method: "POST", body: "{" }),
        16,
      ),
    ).toEqual({ valid: false, status: 400 });
    expect(await readBoundedJsonBody(chunked([new Uint8Array([0x7b, 0xff, 0x7d])]), 16)).toEqual({
      valid: false,
      status: 400,
    });
  });
});

describe("durable mutation limiter client", () => {
  it("passes the session actor and operation, and maps the result", async () => {
    const rpc = vi.fn(async () => ({ data: { allowed: true, retry_after: 0 }, error: null }));
    expect(await durableMutationLimit(rpc, "register")(actor)).toEqual({
      allowed: true,
      retryAfter: 0,
    });
    expect(rpc).toHaveBeenCalledWith("consume_mutation_rate_limit", {
      p_actor: actor,
      p_operation: "register",
    });
  });

  it("maps a refusal with its wait time", async () => {
    const rpc = async () => ({ data: { allowed: false, retry_after: 42 }, error: null });
    expect(await durableMutationLimit(rpc, "create_round")(actor)).toEqual({
      allowed: false,
      retryAfter: 42,
    });
  });

  it("signals a missing staff profile separately", async () => {
    const rpc = async () => ({ data: null, error: { code: "AL403" } });
    await expect(durableMutationLimit(rpc, "review_duplicate")(actor)).rejects.toBeInstanceOf(
      RateLimitForbidden,
    );
  });

  it.each([
    ["database error", { data: null, error: { code: "57014" } }],
    ["missing data", { data: null, error: null }],
    ["wrong types", { data: { allowed: "yes", retry_after: 0 }, error: null }],
    ["negative wait", { data: { allowed: false, retry_after: -1 }, error: null }],
    ["wait over a minute", { data: { allowed: false, retry_after: 61 }, error: null }],
    ["fractional wait", { data: { allowed: false, retry_after: 1.5 }, error: null }],
  ])("fails closed on %s", async (_label, result) => {
    await expect(durableMutationLimit(async () => result, "assign_round")(actor)).rejects.toThrow(
      "rate limiter unavailable",
    );
  });

  it("formats Retry-After as 1 to 60 whole seconds", () => {
    expect(retryAfterSeconds(0)).toBe("1");
    expect(retryAfterSeconds(12.2)).toBe("13");
    expect(retryAfterSeconds(500)).toBe("60");
  });
});

describe("safe failure logging", () => {
  it("logs only event, outcome, a well-formed code and a random reference", () => {
    const log = vi.fn();
    const ref = logSafeFailure("review_duplicate", "rpc_failed", sensitiveError, log);
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0][0] as string;
    expect(JSON.parse(line)).toEqual({
      event: "review_duplicate",
      outcome: "rpc_failed",
      code: "XX000",
      ref,
    });
    for (const value of SENSITIVE) expect(line).not.toContain(value);
  });

  it("drops codes that are not plain SQLSTATE or PostgREST codes", () => {
    expect(safeErrorCode({ code: "PGRST116" })).toBe("PGRST116");
    expect(safeErrorCode({ code: "AL409" })).toBe("AL409");
    expect(safeErrorCode({ code: "Synthetic Haddad" })).toBeUndefined();
    expect(safeErrorCode({ code: 23505 })).toBeUndefined();
    expect(safeErrorCode("23505")).toBeUndefined();
    expect(safeErrorCode(null)).toBeUndefined();
  });
});

describe("review-duplicate handler", () => {
  const result = {
    review_id: reviewId,
    status: "confirmed",
    reviewed_at: "2026-12-20T10:00:00Z",
    beneficiary_id: "b2590000-0000-4000-8000-000000000001",
    matched_beneficiary_id: "b2590000-0000-4000-8000-000000000002",
    beneficiary_status: "duplicate",
    previous_beneficiary_status: "active",
    matched_status: "active",
  };
  const makeDeps = () => ({
    allowedOrigins: [] as string[],
    verifyUser: vi.fn(async (token: string) => ({
      data: { user: token === "staff" ? { id: actor } : null },
      error: token === "staff" ? null : { status: 401 },
    })),
    review: vi.fn<ReviewDependencies["review"]>(async () => ({ data: result, error: null })),
    rateLimit: vi.fn<NonNullable<ReviewDependencies["rateLimit"]>>(async () => ({
      allowed: true,
      retryAfter: 0,
    })),
    log: vi.fn<(line: string) => void>(),
  });
  let deps: ReturnType<typeof makeDeps>;

  beforeEach(() => {
    deps = makeDeps();
  });

  const send = (
    body: unknown = { review_id: reviewId, decision: "confirmed" },
    init: { token?: string | null; method?: string; origin?: string; raw?: string } = {},
  ) => {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (init.token !== null) headers.set("Authorization", `Bearer ${init.token ?? "staff"}`);
    if (init.origin) headers.set("Origin", init.origin);
    const method = init.method ?? "POST";
    return createReviewDuplicateHandler(deps)(
      new Request("https://example.test/functions/v1/review-duplicate", {
        method,
        headers,
        body: method === "POST" ? (init.raw ?? JSON.stringify(body)) : undefined,
      }),
    );
  };

  it("decides a review with the session user as reviewer", async () => {
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: result });
    expect(deps.review).toHaveBeenCalledWith({
      p_review_id: reviewId,
      p_decision: "confirmed",
      p_reviewer: actor,
    });
    expect(deps.rateLimit).toHaveBeenCalledWith(actor);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("answers preflight, wrong method and missing or invalid sessions without work", async () => {
    expect((await send(undefined, { method: "OPTIONS" })).status).toBe(204);
    const get = await send(undefined, { method: "GET" });
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST, OPTIONS");
    expect((await send(undefined, { token: null })).status).toBe(401);
    expect((await send(undefined, { token: "forged" })).status).toBe(401);
    expect(deps.rateLimit).not.toHaveBeenCalled();
    expect(deps.review).not.toHaveBeenCalled();
  });

  it("refuses over quota with Retry-After and does no review work", async () => {
    deps.rateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 17 });
    const response = await send();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect(deps.review).not.toHaveBeenCalled();
  });

  it("answers 403 for an account without a staff profile", async () => {
    deps.rateLimit.mockRejectedValueOnce(new RateLimitForbidden());
    expect((await send()).status).toBe(403);
    expect(deps.review).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when the limiter is unavailable, logging safely", async () => {
    deps.rateLimit.mockRejectedValueOnce(new Error(`boom ${SENSITIVE[0]}`));
    const response = await send();
    expect(response.status).toBe(503);
    expect(deps.review).not.toHaveBeenCalled();
    const line = deps.log.mock.calls[0][0] as string;
    expect(JSON.parse(line)).toMatchObject({
      event: "review_duplicate",
      outcome: "rate_limit_unavailable",
    });
    for (const value of SENSITIVE) expect(line).not.toContain(value);
  });

  it("rejects an oversized body with 413 before reviewing", async () => {
    const response = await send(undefined, {
      raw: JSON.stringify({
        review_id: reviewId,
        decision: "confirmed",
        pad: "x".repeat(REVIEW_BODY_LIMIT),
      }),
    });
    expect(response.status).toBe(413);
    expect(deps.review).not.toHaveBeenCalled();
  });

  it("rejects invalid JSON and invalid input with 400", async () => {
    expect((await send(undefined, { raw: "{" })).status).toBe(400);
    expect((await send({ review_id: "nope", decision: "confirmed" })).status).toBe(400);
    expect((await send({ review_id: reviewId, decision: "merge" })).status).toBe(400);
    expect((await send([reviewId])).status).toBe(400);
    expect(deps.review).not.toHaveBeenCalled();
  });

  it.each([
    ["AL400", 400],
    ["AL403", 403],
    ["AL404", 404],
    ["AL409", 409],
    ["AL410", 409],
  ])("maps %s to %i without logging", async (code, status) => {
    deps.review.mockResolvedValueOnce({ data: null, error: { ...sensitiveError, code } });
    const response = await send();
    expect(response.status).toBe(status);
    expect(deps.log).not.toHaveBeenCalled();
    const text = await response.text();
    for (const value of SENSITIVE) expect(text).not.toContain(value);
  });

  it("logs an unknown database error as a fixed code and reference only", async () => {
    deps.review.mockResolvedValueOnce({ data: null, error: sensitiveError });
    const response = await send();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "Unexpected server error" });
    expect(deps.log).toHaveBeenCalledTimes(1);
    const line = deps.log.mock.calls[0][0] as string;
    const logged = JSON.parse(line);
    expect(Object.keys(logged).sort()).toEqual(["code", "event", "outcome", "ref"]);
    expect(logged).toMatchObject({
      event: "review_duplicate",
      outcome: "rpc_failed",
      code: "XX000",
    });
    for (const value of SENSITIVE) expect(line).not.toContain(value);
  });

  it("logs a thrown exception without its message", async () => {
    deps.review.mockRejectedValueOnce(new Error(`connection reset while saving ${SENSITIVE[1]}`));
    const response = await send();
    expect(response.status).toBe(500);
    const line = deps.log.mock.calls[0][0] as string;
    expect(JSON.parse(line)).toMatchObject({ outcome: "unexpected_exception" });
    for (const value of SENSITIVE) expect(line).not.toContain(value);
    expect(line).not.toContain("connection reset");
  });

  it("applies the shared origin rule (AID-229)", async () => {
    const unlisted = await send(undefined, { origin: "https://evil.example.test" });
    expect(unlisted.status).toBe(403);
    expect(deps.verifyUser).not.toHaveBeenCalled();
    expect(deps.review).not.toHaveBeenCalled();
    const noOrigin = await send();
    expect(noOrigin.status).toBe(200);
    expect(noOrigin.headers.get("access-control-allow-origin")).toBeNull();
    deps.allowedOrigins = ["https://app.example.test"];
    const allowed = await send(undefined, { origin: "https://app.example.test" });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://app.example.test");
    expect(allowed.headers.get("vary")).toBe("Origin");
  });
});

describe("register-beneficiary limits", () => {
  const persisted = {
    id: "a0a3fc52-d369-47c0-b602-ccb1cedb0f06",
    family_name: "Synthetic Hassan",
    status: "active",
    qr_token: "deb59155-e0bc-454b-b381-302110000c41",
    possible_duplicates: [],
  };
  function setup() {
    const deps = {
      verifyUser: vi.fn(async () => ({ data: { user: { id: actor } }, error: null })),
      findStaff: vi.fn(async () => ({ data: { role: "volunteer" }, error: null })),
      register: vi.fn(async () => ({ data: persisted, error: null })),
      recover: vi.fn(async () => ({ data: persisted, error: null })),
      rateLimit: vi.fn(async () => ({ allowed: true, retryAfter: 0 })),
    };
    const handler = createRegistrationHandler({ allowedOrigins: [], ...deps });
    const post = (raw: string) =>
      handler(
        new Request("https://example.test/functions/v1/register-beneficiary", {
          method: "POST",
          headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
          body: raw,
        }),
      );
    return { deps, handler, post };
  }
  const valid = JSON.stringify({ family_name: "Synthetic Hassan", area: "Test area" });

  it("still registers normally and counts the attempt", async () => {
    const { deps, post } = setup();
    expect((await post(valid)).status).toBe(201);
    expect(deps.rateLimit).toHaveBeenCalledWith(actor);
    expect(deps.register).toHaveBeenCalledTimes(1);
  });

  it("refuses over quota with Retry-After before any registration work", async () => {
    const { deps, post } = setup();
    deps.rateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 30 });
    const response = await post(valid);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(deps.register).not.toHaveBeenCalled();
  });

  it("fails closed when the limiter is unavailable", async () => {
    const { deps, post } = setup();
    deps.rateLimit.mockRejectedValueOnce(new Error("rate limiter unavailable"));
    const response = await post(valid);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "Registration failed" });
    expect(deps.register).not.toHaveBeenCalled();
  });

  it("rejects an oversized body with 413 before registering", async () => {
    const { deps, post } = setup();
    const response = await post(
      JSON.stringify({
        family_name: "Synthetic Hassan",
        area: "x".repeat(REGISTRATION_BODY_LIMIT),
      }),
    );
    expect(response.status).toBe(413);
    expect(deps.register).not.toHaveBeenCalled();
  });

  it("does not count recovery reads against the quota", async () => {
    const { deps, handler } = setup();
    const response = await handler(
      new Request("https://example.test/functions/v1/register-beneficiary", {
        method: "GET",
        headers: {
          Authorization: "Bearer token",
          "Idempotency-Key": "e2590000-0000-4000-8000-000000000001",
        },
      }),
    );
    expect(response.status).toBe(200);
    expect(deps.rateLimit).not.toHaveBeenCalled();
  });
});

describe("change-beneficiary-status quota", () => {
  it("refuses over quota with 429 and Retry-After, before changing anything", async () => {
    const change = vi.fn(async () => ({ data: null, error: null }));
    const handler = createLifecycleHandler({
      allowedOrigins: ["https://app.example.test"],
      verifyUser: async () => ({ data: { user: { id: actor } }, error: null }),
      findStaff: async () => ({ data: { role: "coordinator" }, error: null }),
      change,
      rateLimit: async () => ({ allowed: false, retryAfter: 5 }),
    });
    const response = await handler(
      new Request("https://api.example.test", {
        method: "POST",
        headers: {
          Authorization: "Bearer staff",
          "Content-Type": "application/json",
          Origin: "https://app.example.test",
        },
        body: JSON.stringify({
          beneficiary_id: "b2590000-0000-4000-8000-000000000001",
          status: "inactive",
        }),
      }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(await response.json()).toEqual({
      success: false,
      error: "Too many status changes. Wait a minute and try again.",
    });
    expect(change).not.toHaveBeenCalled();
  });
});
