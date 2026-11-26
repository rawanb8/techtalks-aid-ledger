// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { config, proxy } from "../../proxy";
import { verifySupabaseUser } from "../../src/lib/supabase/server";

vi.mock("../../src/lib/supabase/server", () => ({ verifySupabaseUser: vi.fn() }));

const verifyUser = vi.mocked(verifySupabaseUser);

beforeEach(() => vi.resetAllMocks());

describe("authentication proxy", () => {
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
    "/verify",
    "/reports",
  ])("redirects unauthenticated requests for %s to login", async (path) => {
    verifyUser.mockResolvedValue(null);
    const response = await proxy(new NextRequest(`https://aidledger.test${path}`));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://aidledger.test/login");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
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
