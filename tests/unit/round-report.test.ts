// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRoundReportHandler,
  type ReportDependencies,
} from "../../supabase/functions/round-report/handler";
import { parseReportQuery, parseRoundReport } from "../../supabase/functions/_shared/round-report";

const actor = "f1890000-0000-4000-8000-000000000001";
const roundId = "f1892000-0000-4000-8000-000000000001";
const absent = "f1892000-0000-4000-8000-000000000099";
const report = {
  round: {
    id: roundId,
    name: "Synthetic reporting round",
    distribution_date: "2026-12-13",
    status: "active",
  },
  stats: { assigned: 10, completed: 6, pending: 4 },
};
const deps = {
  allowedOrigins: ["https://app.example.test"],
  verifyUser: vi.fn<ReportDependencies["verifyUser"]>(),
  findStaff: vi.fn<ReportDependencies["findStaff"]>(),
  report: vi.fn<ReportDependencies["report"]>(),
};
const handler = createRoundReportHandler(deps);
function request(query = `round_id=${roundId}`, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has("Authorization")) headers.set("Authorization", "Bearer synthetic-session");
  return new Request(`https://api.example.test/functions/v1/round-report?${query}`, {
    ...init,
    headers,
  });
}
async function failure(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("content-type")).toContain("application/json");
  const body = await response.json();
  expect(body).toEqual({ success: false, error: { code, message: expect.any(String) } });
  expect(JSON.stringify(body)).not.toMatch(/synthetic-session|secret|qr_token|pickups|verified_by/);
}
beforeEach(() => {
  vi.resetAllMocks();
  deps.verifyUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
  deps.findStaff.mockResolvedValue({ data: { role: "coordinator" }, error: null });
  deps.report.mockResolvedValue({ data: report, error: null, status: 200 });
});

describe("API-12 contract and authoritative response", () => {
  it.each(["planned", "active", "completed", "cancelled"])("reports a %s round", async (status) => {
    const data = { ...report, round: { ...report.round, status } };
    deps.report.mockResolvedValueOnce({ data, error: null });
    const response = await handler(request(`round_id=${roundId.toUpperCase()}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(deps.verifyUser).toHaveBeenCalledExactlyOnceWith("synthetic-session");
    expect(deps.findStaff).toHaveBeenCalledExactlyOnceWith(actor);
    expect(deps.report).toHaveBeenCalledExactlyOnceWith({ p_round_id: roundId });
    expect(deps.verifyUser.mock.invocationCallOrder[0]).toBeLessThan(
      deps.findStaff.mock.invocationCallOrder[0],
    );
    expect(deps.findStaff.mock.invocationCallOrder[0]).toBeLessThan(
      deps.report.mock.invocationCallOrder[0],
    );
  });
  it.each([
    { assigned: 10, completed: 6, pending: 4 },
    { assigned: 10, completed: 0, pending: 10 },
    { assigned: 0, completed: 0, pending: 0 },
    { assigned: 10, completed: 10, pending: 0 },
    { assigned: 10, completed: 6, pending: 3 },
    { assigned: 10, completed: 6, pending: 0 },
  ])("passes through valid persisted totals %j without guessing pending", async (stats) => {
    deps.report.mockResolvedValueOnce({ data: { ...report, stats }, error: null });
    const response = await handler(request());
    expect(response.status).toBe(200);
    expect((await response.json()).data.stats).toEqual(stats);
  });
  it("refetches the database operation on every request, without retaining old counts", async () => {
    const refreshed = { ...report, stats: { assigned: 10, completed: 7, pending: 3 } };
    deps.report
      .mockResolvedValueOnce({ data: report, error: null })
      .mockResolvedValueOnce({ data: refreshed, error: null });
    expect((await (await handler(request())).json()).data).toEqual(report);
    expect((await (await handler(request())).json()).data).toEqual(refreshed);
    expect(deps.report).toHaveBeenCalledTimes(2);
  });
  it("copies only approved fields, excluding PII and receipt fields", async () => {
    deps.report.mockResolvedValueOnce({
      data: {
        ...report,
        pickups: ["secret"],
        replayed: true,
        round: { ...report.round, qr_token: "secret", created_by: actor },
        stats: { ...report.stats, ineligible_uncollected: 0, phone: "secret" },
        beneficiary: { family_name: "secret", phone: "secret" },
      },
      error: null,
    });
    expect(await (await handler(request())).json()).toEqual({ success: true, data: report });
  });
});

describe("authorization and ordering", () => {
  it.each(["", "Basic secret", "Bearer", "Bearer a b"])(
    "denies missing/malformed token %j",
    async (token) => {
      await failure(
        await handler(request("bad=secret", { headers: { Authorization: token } })),
        401,
        "SIGN_IN_REQUIRED",
      );
      expect(deps.verifyUser).not.toHaveBeenCalled();
      expect(deps.report).not.toHaveBeenCalled();
    },
  );
  it.each(["invalid", "expired"])("denies an %s token before profile/input/lookup", async () => {
    deps.verifyUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 401 } });
    await failure(await handler(request("round_id=malformed")), 401, "SIGN_IN_REQUIRED");
    expect(deps.findStaff).not.toHaveBeenCalled();
    expect(deps.report).not.toHaveBeenCalled();
  });
  it.each(["volunteer", null, "unknown"])("withholds existence for profile %j", async (role) => {
    deps.findStaff.mockResolvedValue({ data: role ? { role } : null, error: null });
    const bodies = [];
    for (const query of [`round_id=${roundId}`, `round_id=${absent}`, "unexpected=secret"]) {
      const response = await handler(request(query));
      expect(response.status).toBe(403);
      bodies.push(await response.json());
    }
    expect(bodies[0]).toEqual(bodies[1]);
    expect(bodies[1]).toEqual(bodies[2]);
    expect(deps.report).not.toHaveBeenCalled();
  });
  it.each([0, 429, 500, 503])("maps unavailable Auth (%s) to 503", async (status) => {
    deps.verifyUser.mockResolvedValueOnce({ data: { user: null }, error: { status } });
    await failure(await handler(request()), 503, "SERVICE_UNAVAILABLE");
    expect(deps.report).not.toHaveBeenCalled();
  });
  it("maps profile dependency failure to 503 rather than denial", async () => {
    deps.findStaff.mockResolvedValueOnce({ data: null, error: { message: "secret" } });
    await failure(await handler(request()), 503, "SERVICE_UNAVAILABLE");
    expect(deps.report).not.toHaveBeenCalled();
  });
  it.each(["verifyUser", "findStaff", "report"] as const)(
    "safely handles thrown %s failures",
    async (method) => {
      deps[method].mockRejectedValueOnce(new Error("secret"));
      await failure(await handler(request()), 503, "SERVICE_UNAVAILABLE");
    },
  );
});

describe("request validation, CORS and methods", () => {
  it.each([
    "",
    "round_id=",
    "round_id=bad",
    `round_id=%20${roundId}`,
    `round_id=${roundId}%20`,
    `round_id=${roundId}&round_id=${roundId}`,
    `round_id=${roundId}&assigned=10`,
    `round_id=${roundId}&actor=${actor}`,
    `round_id=${roundId}&role=coordinator`,
    `round_id=${roundId}&page=1`,
    `round_id=${roundId}&other=`,
    "ROUND_ID=" + roundId,
  ])("rejects invalid query %j after authorization", async (query) => {
    await failure(await handler(request(query)), 400, "INVALID_INPUT");
    expect(deps.findStaff).toHaveBeenCalledOnce();
    expect(deps.report).not.toHaveBeenCalled();
    expect(parseReportQuery(new URLSearchParams(query))).toBeNull();
  });
  it.each(["Content-Length", "Transfer-Encoding"])(
    "rejects GET body framing %s",
    async (header) => {
      const headers = { [header]: header === "Content-Length" ? "1" : "chunked" };
      await failure(await handler(request(undefined, { headers })), 400, "INVALID_INPUT");
      expect(deps.report).not.toHaveBeenCalled();
    },
  );
  it("rejects a body on a gateway-provided GET request without reading it", async () => {
    const req = request();
    Object.defineProperty(req, "body", { value: new ReadableStream() });
    await failure(await handler(req), 400, "INVALID_INPUT");
    expect(deps.report).not.toHaveBeenCalled();
  });
  it.each(["POST", "PUT", "DELETE", "HEAD", "PATCH"])(
    "rejects method %s before auth",
    async (method) => {
      const response = await handler(request(undefined, { method }));
      await failure(response, 405, "METHOD_NOT_ALLOWED");
      expect(response.headers.get("Allow")).toBe("GET, OPTIONS");
      expect(deps.verifyUser).not.toHaveBeenCalled();
    },
  );
  it("handles allowed preflight without any backend calls", async () => {
    const response = await handler(
      request("bad=secret", { method: "OPTIONS", headers: { Origin: deps.allowedOrigins[0] } }),
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(deps.allowedOrigins[0]);
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(deps.verifyUser).not.toHaveBeenCalled();
    expect(deps.report).not.toHaveBeenCalled();
  });
  it.each(["GET", "OPTIONS"])(
    "denies disallowed origin for %s before authentication",
    async (method) => {
      const response = await handler(
        request(undefined, { method, headers: { Origin: "https://other.example.test" } }),
      );
      await failure(response, 403, "FORBIDDEN");
      expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
      expect(deps.verifyUser).not.toHaveBeenCalled();
    },
  );
  it("returns CORS headers on allowed-origin errors", async () => {
    const response = await handler(request("bad", { headers: { Origin: deps.allowedOrigins[0] } }));
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(deps.allowedOrigins[0]);
    expect(response.headers.get("Vary")).toBe("Origin");
  });
  it("uses a configured limiter only, after authorized valid input", async () => {
    const rateLimit = vi.fn().mockResolvedValue({ allowed: false, retryAfter: 1.3 });
    const limited = createRoundReportHandler({ ...deps, rateLimit });
    const response = await limited(request());
    await failure(response, 429, "RATE_LIMITED");
    expect(response.headers.get("Retry-After")).toBe("2");
    expect(response.headers.get("Access-Control-Expose-Headers")).toBe("Retry-After");
    expect(rateLimit).toHaveBeenCalledExactlyOnceWith(actor);
    expect(deps.report).not.toHaveBeenCalled();
  });
  it.each([NaN, Infinity, Number.MAX_VALUE])(
    "allows limiter success and fails safely on invalid retry %s",
    async (retryAfter) => {
      const rateLimit = vi
        .fn()
        .mockResolvedValueOnce({ allowed: true, retryAfter: 0 })
        .mockResolvedValueOnce({ allowed: false, retryAfter });
      const limited = createRoundReportHandler({ ...deps, rateLimit });
      expect((await limited(request())).status).toBe(200);
      await failure(await limited(request()), 503, "SERVICE_UNAVAILABLE");
    },
  );
});

describe("untrusted database response", () => {
  it.each([
    null,
    {},
    { ...report, round: null },
    { ...report, stats: null },
    { ...report, round: { ...report.round, id: absent } },
    { ...report, round: { ...report.round, distribution_date: "2026-02-30" } },
    { ...report, round: { ...report.round, name: 1 } },
    { ...report, round: { ...report.round, status: "unknown" } },
    ...[
      { assigned: -1, completed: 0, pending: 0 },
      { assigned: 10, completed: 6.5, pending: 3 },
      { assigned: 10, completed: 6, pending: -1 },
      { assigned: 10, completed: 6, pending: 5 },
      { assigned: 10, completed: 11, pending: 0 },
      { assigned: "10", completed: 6, pending: 4 },
      { assigned: 10, completed: 6 },
      { assigned: Number.MAX_SAFE_INTEGER + 1, completed: 0, pending: 0 },
      { assigned: 10, completed: NaN, pending: 0 },
      { assigned: Infinity, completed: 0, pending: 0 },
    ].map((stats) => ({ ...report, stats })),
  ])("withholds malformed or mismatched data (%#)", async (data) => {
    expect(parseRoundReport(data, roundId)).toBeNull();
    deps.report.mockResolvedValueOnce({ data, error: null });
    await failure(await handler(request()), 500, "INTERNAL");
  });
  it.each([
    ["AL400", 400, "INVALID_INPUT"],
    ["AL403", 403, "FORBIDDEN"],
    ["AL404", 404, "ROUND_NOT_FOUND"],
    ["XX000", 500, "INTERNAL"],
    ["PGRST000", 503, "SERVICE_UNAVAILABLE"],
    ["PGRST202", 503, "SERVICE_UNAVAILABLE"],
    ["08006", 503, "SERVICE_UNAVAILABLE"],
    ["57014", 503, "SERVICE_UNAVAILABLE"],
    ["PGRST301", 401, "SIGN_IN_REQUIRED"],
    ["PGRST303", 401, "SIGN_IN_REQUIRED"],
  ])("maps SQL error %s safely", async (code, status, expected) => {
    deps.report.mockResolvedValueOnce({
      data: report,
      error: { code, message: "secret", details: "secret" },
    });
    await failure(await handler(request()), status as number, expected as string);
  });
  it.each([0, 401, 408, 429, 502, 503, 504])(
    "maps RPC transport status %s safely",
    async (status) => {
      deps.report.mockResolvedValueOnce({ data: null, error: { message: "secret" }, status });
      await failure(
        await handler(request()),
        status === 401 ? 401 : 503,
        status === 401 ? "SIGN_IN_REQUIRED" : "SERVICE_UNAVAILABLE",
      );
    },
  );
});
