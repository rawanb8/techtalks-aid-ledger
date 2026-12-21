// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { config, proxy } from "../../proxy";
import { readStaffSessionFromCookies } from "../../src/lib/auth/server";
import { verifySupabaseUser } from "../../src/lib/supabase/server";
import {
  createStaffHandoff,
  readStaffHandoff,
  STAFF_HANDOFF_HEADER,
} from "../../src/lib/auth/request-handoff";

vi.mock("../../src/lib/auth/server", () => ({ readStaffSessionFromCookies: vi.fn() }));
vi.mock("../../src/lib/supabase/server", () => ({ verifySupabaseUser: vi.fn() }));

const readStaff = vi.mocked(readStaffSessionFromCookies);
const verifyUser = vi.mocked(verifySupabaseUser);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("authentication proxy", () => {
  it("binds the handoff to refreshed cookies and retains Auth cookie/cache headers", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    const staff = { userId: "staff-id", role: "coordinator" as const, user: { name: "Staff" } };
    readStaff.mockImplementation(async (cookieMethods) => {
      await cookieMethods.setAll!(
        [{ name: "session", value: "refreshed", options: { httpOnly: true, path: "/" } }],
        { "cache-control": "private, no-store", pragma: "no-cache" },
      );
      return staff;
    });
    const request = new NextRequest("https://aidledger.test/reports", {
      headers: { cookie: "session=old" },
    });
    const response = await proxy(request);
    const value = response.headers.get(`x-middleware-request-${STAFF_HANDOFF_HEADER}`);
    expect(readStaffHandoff(value, request.cookies.getAll())).toEqual(staff);
    expect(readStaffHandoff(value, [{ name: "session", value: "old" }])).toBeNull();
    expect(response.cookies.get("session")).toMatchObject({ value: "refreshed", httpOnly: true });
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("overwrites client assertions with a freshly verified cookie-bound request assertion", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    const staff = {
      userId: "staff-id",
      role: "coordinator" as const,
      user: { name: "Current coordinator" },
    };
    readStaff.mockResolvedValue(staff);
    const request = new NextRequest("https://aidledger.test/reports", {
      headers: { cookie: "session=current", [STAFF_HANDOFF_HEADER]: "forged" },
    });
    const response = await proxy(request);
    const forwarded = response.headers.get(`x-middleware-request-${STAFF_HANDOFF_HEADER}`);
    expect(readStaffHandoff(forwarded, request.cookies.getAll())).toEqual(staff);
    expect(response.headers.get(STAFF_HANDOFF_HEADER)).toBeNull();
    expect(readStaff).toHaveBeenCalledOnce();
    expect(verifyUser).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("does not add profile reads to shared-route prefetches", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    verifyUser.mockResolvedValue({ id: "staff-id", email: "synthetic@example.test" } as Awaited<
      ReturnType<typeof verifySupabaseUser>
    >);
    const request = new NextRequest("https://aidledger.test/dashboard", {
      headers: { cookie: "session=current", "next-router-prefetch": "1" },
    });
    const response = await proxy(request);
    expect(
      readStaffHandoff(
        response.headers.get(`x-middleware-request-${STAFF_HANDOFF_HEADER}`),
        request.cookies.getAll(),
      ),
    ).toEqual({ userId: "staff-id", user: { email: "synthetic@example.test" } });
    expect(verifyUser).toHaveBeenCalledOnce();
    expect(readStaff).not.toHaveBeenCalled();
  });
  it("reauthenticates replayed assertions and observes role changes and session revocation", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    const coordinator = {
      userId: "staff-id",
      role: "coordinator" as const,
      user: { name: "Staff" },
    };
    const previous = createStaffHandoff(coordinator, [{ name: "session", value: "current" }])!;
    const request = () =>
      new NextRequest("https://aidledger.test/reports", {
        headers: { cookie: "session=current", [STAFF_HANDOFF_HEADER]: previous },
      });
    readStaff
      .mockResolvedValueOnce(coordinator)
      .mockResolvedValueOnce({ ...coordinator, role: "volunteer" })
      .mockResolvedValueOnce(null);
    expect((await proxy(request())).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(request())).headers.get("location")).toBe(
      "https://aidledger.test/dashboard",
    );
    expect((await proxy(request())).headers.get("location")).toBe("https://aidledger.test/login");
    expect(readStaff).toHaveBeenCalledTimes(3);
  });
  it("strips a client assertion even when no handoff key is configured", async () => {
    verifyUser.mockResolvedValue({ id: "staff-id" } as Awaited<
      ReturnType<typeof verifySupabaseUser>
    >);
    const response = await proxy(
      new NextRequest("https://aidledger.test/dashboard", {
        headers: { [STAFF_HANDOFF_HEADER]: "forged" },
      }),
    );
    expect(response.headers.get(`x-middleware-request-${STAFF_HANDOFF_HEADER}`)).toBeNull();
    expect(response.headers.get("x-middleware-override-headers")).not.toBeNull();
    expect(verifyUser).toHaveBeenCalledOnce();
  });
  it("protects every staff route and its descendants while keeping login public", () => {
    expect(config.matcher).toEqual([
      "/dashboard/:path*",
      "/beneficiaries/:path*",
      "/duplicates/:path*",
      "/distributions/:path*",
      "/verify/:path*",
      "/reports/:path*",
    ]);
    expect(config.matcher).not.toContain("/login");
  });

  it.each([
    "/dashboard",
    "/beneficiaries",
    "/beneficiaries/register",
    "/duplicates",
    "/distributions",
    "/distributions/new",
    "/distributions/demo-round-1",
    "/distributions/demo-round-1/assign",
    "/verify",
    "/reports",
  ])("redirects unauthenticated requests for %s to login", async (path) => {
    readStaff.mockResolvedValue(null);
    verifyUser.mockResolvedValue(null);
    const response = await proxy(new NextRequest(`https://aidledger.test${path}`));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://aidledger.test/login");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([
    "/duplicates",
    "/distributions",
    "/distributions/new",
    "/distributions/demo-round-1",
    "/distributions/demo-round-1/assign",
    "/reports",
    "/reports/details",
  ])("redirects a volunteer from %s before rendering", async (path) => {
    readStaff.mockResolvedValue({
      userId: "staff-id",
      role: "volunteer",
      user: { name: "Volunteer" },
    });

    const response = await proxy(new NextRequest(`https://aidledger.test${path}`));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://aidledger.test/dashboard");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-middleware-next")).toBeNull();
    expect(await response.text()).toBe("");
    expect(readStaff).toHaveBeenCalledOnce();
    expect(verifyUser).not.toHaveBeenCalled();
  });

  it("passes a coordinator through and checks their current role again on the next request", async () => {
    readStaff
      .mockResolvedValueOnce({
        userId: "staff-id",
        role: "coordinator",
        user: { name: "Staff member" },
      })
      .mockResolvedValueOnce({
        userId: "staff-id",
        role: "volunteer",
        user: { name: "Staff member" },
      });

    const request = () => new NextRequest("https://aidledger.test/reports");
    const allowed = await proxy(request());
    expect(allowed.headers.get("x-middleware-next")).toBe("1");
    expect(allowed.headers.get("location")).toBeNull();

    const denied = await proxy(request());
    expect(denied.headers.get("location")).toBe("https://aidledger.test/dashboard");
    expect(readStaff).toHaveBeenCalledTimes(2);
    expect(verifyUser).not.toHaveBeenCalled();
  });

  it("forwards refreshed cookies when redirecting a volunteer to the dashboard", async () => {
    readStaff.mockImplementation(async (cookieMethods) => {
      expect(await cookieMethods.getAll()).toEqual([{ name: "session", value: "old" }]);
      await cookieMethods.setAll!(
        [{ name: "session", value: "refreshed", options: { path: "/" } }],
        { "cache-control": "private, no-store", pragma: "no-cache" },
      );
      return { userId: "staff-id", role: "volunteer", user: { name: "Volunteer" } };
    });

    const response = await proxy(
      new NextRequest("https://aidledger.test/duplicates", { headers: { cookie: "session=old" } }),
    );

    expect(response.headers.get("location")).toBe("https://aidledger.test/dashboard");
    expect(response.cookies.get("session")).toMatchObject({ value: "refreshed", path: "/" });
    expect(response.headers.get("pragma")).toBe("no-cache");
  });

  it("passes authenticated requests through and propagates refreshed cookies and cache headers", async () => {
    verifyUser.mockImplementation(async (cookieMethods) => {
      expect(await cookieMethods.getAll()).toEqual([{ name: "session", value: "old" }]);
      await cookieMethods.setAll!(
        [{ name: "session", value: "refreshed", options: { httpOnly: true, path: "/" } }],
        { "cache-control": "private, no-store", pragma: "no-cache", expires: "0" },
      );
      return { id: "staff-id" } as Awaited<ReturnType<typeof verifySupabaseUser>>;
    });
    const request = new NextRequest("https://aidledger.test/dashboard", {
      headers: { cookie: "session=old" },
    });
    const response = await proxy(request);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("location")).toBeNull();
    expect(response.cookies.get("session")?.value).toBe("refreshed");
    expect(request.cookies.get("session")?.value).toBe("refreshed");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
    expect(readStaff).not.toHaveBeenCalled();
  });

  it("propagates cleared session cookies when redirecting to login", async () => {
    verifyUser.mockImplementation(async (cookieMethods) => {
      await cookieMethods.setAll!([{ name: "session", value: "", options: { maxAge: 0 } }], {});
      return null;
    });
    const response = await proxy(new NextRequest("https://aidledger.test/dashboard"));
    expect(response.headers.get("location")).toBe("https://aidledger.test/login");
    expect(response.cookies.get("session")?.maxAge).toBe(0);
  });
});
