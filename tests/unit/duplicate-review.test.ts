// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  DuplicateDecision,
  ReviewDuplicateResponse,
  ReviewDuplicateResult,
} from "../../src/types/duplicate-review";

type Handler = (request: Request) => Promise<Response>;
const getUser = vi.fn();
const rpc = vi.fn();
const serverErrors = vi.fn();
const reviewer = "11111111-1111-4111-8111-111111111111";
const reviewId = "dddddddd-0000-4000-8000-000000000001";
const result: ReviewDuplicateResult = {
  review_id: reviewId,
  status: "confirmed",
  reviewed_at: "2026-11-29T12:00:00Z",
  beneficiary_id: "aaaaaaaa-0000-4000-8000-000000000002",
  beneficiary_status: "duplicate",
  previous_beneficiary_status: "active",
  matched_beneficiary_id: "aaaaaaaa-0000-4000-8000-000000000001",
  matched_status: "active",
};

// Exercise the existing Deno entry point unchanged. The installed TypeScript
// compiler erases types; only the Supabase SDK import and Deno host are replaced.
// Auth/RPC responses are mocks: this is not a PostgreSQL or RLS integration test.
const source = readFileSync(
  new URL("../../supabase/functions/review-duplicate/index.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadHandler(allowedOrigins = ""): Handler {
  let handler: Handler | undefined;
  runInNewContext(compiled, {
    exports: {},
    Response,
    console: { error: serverErrors },
    require: (name: string) => {
      if (name !== "npm:@supabase/supabase-js@2") throw new Error(`Unexpected import: ${name}`);
      return { createClient: () => ({ auth: { getUser }, rpc }) };
    },
    Deno: {
      env: {
        get: (name: string) => {
          const values: Record<string, string> = {
            SUPABASE_URL: "https://example.test",
            SUPABASE_SERVICE_ROLE_KEY: "synthetic-server-key",
            ALLOWED_ORIGINS: allowedOrigins,
          };
          return values[name];
        },
      },
      serve: (callback: Handler) => {
        handler = callback;
      },
    },
  });
  if (!handler) throw new Error("Review function did not register its handler");
  return handler;
}

function post(
  body: unknown = { review_id: reviewId, decision: "confirmed" },
  authorization: string | null = "Bearer coordinator-session",
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    Origin: "http://localhost:3000",
  });
  if (authorization !== null) headers.set("Authorization", authorization);
  return new Request("https://example.test/functions/v1/review-duplicate", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: reviewer } }, error: null });
  rpc.mockResolvedValue({ data: result, error: null });
});

describe("existing API-04 Edge handler (mocked Auth and RPC)", () => {
  it("answers preflight without authentication or a database operation", async () => {
    const response = await loadHandler()(
      new Request("https://example.test", { method: "OPTIONS" }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
    expect(response.headers.get("access-control-allow-headers")).toContain("authorization");
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects other HTTP methods without reaching Auth or RPC", async () => {
    const response = await loadHandler()(new Request("https://example.test"));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST, OPTIONS");
    expect(await response.json()).toEqual({ success: false, error: "Method not allowed" });
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([null, "", "Basic token"])(
    "rejects missing or non-bearer authorization %j",
    async (authorization) => {
      expect((await loadHandler()(post(undefined, authorization))).status).toBe(401);
      expect(getUser).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it.each([
    { data: { user: null }, error: null },
    { data: { user: { id: reviewer } }, error: { status: 401 } },
  ])("rejects an unverified session before the RPC", async (auth) => {
    getUser.mockResolvedValue(auth);
    expect((await loadHandler()(post())).status).toBe(401);
    expect(getUser).toHaveBeenCalledWith("coordinator-session");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON without calling the RPC", async () => {
    const response = await loadHandler()(
      new Request("https://example.test", {
        method: "POST",
        headers: { Authorization: "Bearer coordinator-session" },
        body: "{",
      }),
    );
    expect(response.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    null,
    [],
    {},
    { review_id: "not-a-uuid", decision: "confirmed" },
    { review_id: 12, decision: "confirmed" },
    { review_id: `${reviewId}extra`, decision: "confirmed" },
    { review_id: reviewId, decision: "pending" },
    { review_id: reviewId, decision: "Confirmed" },
    { review_id: reviewId, decision: "merge" },
  ])("rejects invalid review input %j without a mutation", async (body) => {
    const response = await loadHandler()(post(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      success: false,
      error: "Invalid review ID or decision",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(["confirmed", "dismissed"] satisfies DuplicateDecision[])(
    "forwards a %s decision and verified reviewer, and returns the implemented contract",
    async (decision) => {
      const data: ReviewDuplicateResult = {
        ...result,
        status: decision,
        beneficiary_status: decision === "confirmed" ? "duplicate" : "inactive",
        previous_beneficiary_status: "inactive",
        matched_status: "inactive",
      };
      rpc.mockResolvedValue({ data, error: null });
      const response = await loadHandler()(
        post({ review_id: reviewId, decision, reviewed_by: "forged-id", role: "coordinator" }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(rpc).toHaveBeenCalledExactlyOnceWith("review_duplicate", {
        p_review_id: reviewId,
        p_decision: decision,
        p_reviewer: reviewer,
      });
      expect(await response.json()).toEqual({
        success: true,
        data,
      } satisfies ReviewDuplicateResponse);
    },
  );

  it.each([
    ["AL400", 400, "Invalid review ID or decision"],
    ["AL403", 403, "You do not have permission to perform this action."],
    ["AL404", 404, "Review not found"],
    ["AL409", 409, "This review has already been resolved"],
    [
      "AL410",
      409,
      "The matched household is already marked as a duplicate. Review it against the original household instead.",
    ],
    ["23514", 500, "Unexpected server error"],
  ] as const)(
    "maps RPC %s to HTTP %s without returning SQL details or retrying",
    async (code, status, error) => {
      rpc.mockResolvedValue({ data: null, error: { code, message: "Private SQL details" } });
      const response = await loadHandler()(post());
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        success: false,
        error,
      } satisfies ReviewDuplicateResponse);
      expect(rpc).toHaveBeenCalledOnce();
    },
  );

  it("propagates the RPC's volunteer rejection using the verified volunteer ID", async () => {
    const volunteer = "22222222-2222-4222-8222-222222222222";
    getUser.mockResolvedValue({ data: { user: { id: volunteer } }, error: null });
    rpc.mockResolvedValue({ data: null, error: { code: "AL403" } });
    expect(
      (
        await loadHandler()(
          post({
            review_id: reviewId,
            decision: "dismissed",
            reviewed_by: reviewer,
            role: "coordinator",
          }),
        )
      ).status,
    ).toBe(403);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("review_duplicate", {
      p_review_id: reviewId,
      p_decision: "dismissed",
      p_reviewer: volunteer,
    });
  });

  it("returns a safe failure without retrying an ambiguous RPC exception", async () => {
    rpc.mockRejectedValue(new Error("Private transport details"));
    const response = await loadHandler()(post());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "Unexpected server error" });
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("does not call the RPC when Auth throws", async () => {
    getUser.mockRejectedValue(new Error("Auth unavailable"));
    const response = await loadHandler()(post());
    expect(response.status).toBe(500);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reflects only configured CORS origins on successful and rejected requests", async () => {
    const handler = loadHandler(" http://localhost:3000, https://workspace.example.test ");
    const allowed = await handler(post());
    expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    expect(allowed.headers.get("vary")).toBe("Origin");
    const request = post({}, null);
    request.headers.set("Origin", "https://unlisted.example.test");
    const rejected = await handler(request);
    expect(rejected.status).toBe(401);
    expect(rejected.headers.get("access-control-allow-origin")).toBeNull();
    expect(rejected.headers.get("vary")).toBe("Origin");
  });
});
