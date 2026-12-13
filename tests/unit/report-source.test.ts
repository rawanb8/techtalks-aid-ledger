import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoundReportHandler } from "../../supabase/functions/round-report/handler";
import { loadRoundReport } from "../../src/features/reporting/report-source";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  session: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("../../src/lib/auth/server", () => ({ requireRouteAccess: mocks.guard }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error("REDIRECT:" + path);
  },
}));
vi.mock("../../src/lib/supabase/config", () => ({
  getSupabasePublicConfig: () => ({
    url: "https://example.supabase.co",
    publicKey: "public-test-key",
  }),
}));
vi.mock("../../src/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({ auth: { getSession: mocks.session } }),
}));

const roundId = "f1880000-0000-4000-8000-000000000001";
const report = {
  round: {
    id: roundId,
    name: "Synthetic report",
    distribution_date: "2026-12-13",
    status: "active",
  },
  stats: { assigned: 10, completed: 6, pending: 4 },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.guard.mockResolvedValue({ userId: "coordinator", role: "coordinator" });
  mocks.session.mockResolvedValue({
    data: { session: { user: { id: "coordinator" }, access_token: "staff-test-token" } },
    error: null,
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("report server integration", () => {
  it("calls the merged handler with staff credentials and refreshes without caching", async () => {
    const read = vi.fn().mockResolvedValue({ data: report, error: null });
    const handler = createRoundReportHandler({
      allowedOrigins: [],
      verifyUser: async (token) => ({
        data: { user: token === "staff-test-token" ? { id: "coordinator" } : null },
        error: null,
      }),
      findStaff: async () => ({ data: { role: "coordinator" }, error: null }),
      report: read,
    });
    mocks.fetch.mockImplementation((url, options) => handler(new Request(url, options)));
    expect(await loadRoundReport(roundId)).toEqual({ status: "ready", report });
    read.mockResolvedValueOnce({
      data: { ...report, stats: { assigned: 10, completed: 7, pending: 3 } },
      error: null,
    });
    expect(await loadRoundReport(roundId)).toMatchObject({
      report: { stats: { completed: 7, pending: 3 } },
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(String(url)).toBe(
      "https://example.supabase.co/functions/v1/round-report?round_id=" + roundId,
    );
    expect(options).toMatchObject({
      method: "GET",
      cache: "no-store",
      redirect: "error",
      headers: { Authorization: "Bearer staff-test-token", apikey: "public-test-key" },
    });
    expect(read).toHaveBeenCalledWith({ p_round_id: roundId });
  });

  it("rejects invalid input before transport", async () => {
    expect(await loadRoundReport("invalid")).toEqual({ status: "not-found" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["/login", "/dashboard"])("respects role and guest denial at %s", async (path) => {
    mocks.guard.mockRejectedValueOnce(new Error("REDIRECT:" + path));
    await expect(loadRoundReport(roundId)).rejects.toThrow("REDIRECT:" + path);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects a switched session", async () => {
    mocks.session.mockResolvedValueOnce({
      data: { session: { user: { id: "other" } } },
      error: null,
    });
    await expect(loadRoundReport(roundId)).rejects.toThrow("REDIRECT:/login");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [401, "/login"],
    [403, "/dashboard"],
  ] as const)("clears access on backend HTTP %s", async (status, path) => {
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status }));
    await expect(loadRoundReport(roundId)).rejects.toThrow("REDIRECT:" + path);
  });

  it.each([
    [404, "ROUND_NOT_FOUND", "not-found"],
    [503, "SERVICE_UNAVAILABLE", "unavailable"],
    [429, "RATE_LIMITED", "error"],
    [404, "INTERNAL", "error"],
  ])("handles HTTP %s with code %s", async (status, code, expected) => {
    mocks.fetch.mockResolvedValueOnce(
      Response.json(
        { success: false, error: { code, message: "Synthetic failure" } },
        { status: Number(status) },
      ),
    );
    expect(await loadRoundReport(roundId)).toEqual({ status: expected });
  });

  it("withholds malformed totals and permits a fresh read after failure", async () => {
    mocks.fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { ...report, stats: { assigned: 10, completed: 9, pending: 4 } },
      }),
    );
    expect(await loadRoundReport(roundId)).toEqual({ status: "error" });
    mocks.fetch.mockRejectedValueOnce(new Error("Transport failure"));
    expect(await loadRoundReport(roundId)).toEqual({ status: "error" });
    mocks.fetch.mockResolvedValueOnce(Response.json({ success: true, data: report }));
    expect(await loadRoundReport(roundId)).toEqual({ status: "ready", report });
  });
});
