// @vitest-environment node
import { createChunks } from "@supabase/ssr";
import { type NextResponse, NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "../../proxy";

const appUrl = "https://aidledger.test";
const supabaseUrl = "https://session-test.supabase.co";
const cookieName = "sb-session-test-auth-token";
const publicKey = "test-public-key";
const user = {
  id: "fixture-user-id",
  email: "fixture@example.test",
  app_metadata: { provider: "google" },
};
const fetchAuth = vi.fn<typeof fetch>();

function storedSession(expiresIn: number) {
  return {
    access_token: "old-access-token",
    refresh_token: "old-refresh-token",
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user,
  };
}

function renewedSession() {
  return {
    ...storedSession(3600),
    access_token: "new-access-token",
    refresh_token: "new-refresh-token",
    expires_in: 3600,
    token_type: "bearer",
  };
}

function sessionRequest(path: string, session: unknown) {
  const encoded = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  const cookie = createChunks(cookieName, encoded)
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  return new NextRequest(appUrl + path, { headers: { cookie } });
}

function fetchRequest(index: number) {
  return new Request(...fetchAuth.mock.calls[index]);
}

function authError(code: string, status: number) {
  return Response.json(
    { code, message: "Test Auth failure" },
    { status, headers: { "X-Supabase-Api-Version": "2024-01-01" } },
  );
}

async function expectLoginRedirect(response: NextResponse) {
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe(`${appUrl}/login`);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("x-middleware-next")).toBeNull();
  expect(await response.text()).toBe("");
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", publicKey);
  fetchAuth.mockReset();
  fetchAuth.mockRejectedValue(new Error("Unexpected Supabase request in test"));
  vi.stubGlobal("fetch", fetchAuth);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Proxy session verification with the Supabase SSR client", () => {
  it("refreshes an expired access token and preserves rotated cookies in both directions", async () => {
    fetchAuth
      .mockResolvedValueOnce(Response.json(renewedSession()))
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json(user));
    const expired = storedSession(-600);
    const request = sessionRequest("/dashboard", {
      ...expired,
      user: { ...user, user_metadata: { fixturePadding: "x".repeat(5000) } },
    });
    const oldChunks = request.cookies.getAll();
    expect(oldChunks.length).toBeGreaterThan(1);

    const response = await proxy(request);

    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("cache-control")).toContain("private");
    expect(response.headers.get("cache-control")).toContain("no-store");
    const refreshRequest = fetchRequest(0);
    expect(refreshRequest.url).toBe(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`);
    expect(refreshRequest.method).toBe("POST");
    expect(await refreshRequest.json()).toEqual({ refresh_token: expired.refresh_token });
    expect(fetchRequest(1).url).toBe(`${supabaseUrl}/auth/v1/user`);
    expect(fetchRequest(1).headers.get("authorization")).toBe("Bearer new-access-token");

    const renewed = response.cookies.get(cookieName)!;
    expect(renewed).toMatchObject({ path: "/", sameSite: "lax" });
    expect(renewed.value.startsWith("base64-")).toBe(true);
    expect(JSON.parse(Buffer.from(renewed.value.slice(7), "base64url").toString())).toMatchObject({
      access_token: "new-access-token",
      refresh_token: "new-refresh-token",
    });
    expect(request.cookies.get(cookieName)?.value).toBe(renewed.value);
    expect(response.headers.get("x-middleware-request-cookie")).toContain(renewed.value);
    for (const { name } of oldChunks) {
      expect(response.cookies.get(name)).toMatchObject({ value: "", maxAge: 0, path: "/" });
    }

    const nextRequest = new NextRequest(`${appUrl}/dashboard`, {
      headers: { cookie: `${renewed.name}=${renewed.value}` },
    });
    expect((await proxy(nextRequest)).headers.get("x-middleware-next")).toBe("1");
    expect(fetchRequest(2).url).toBe(`${supabaseUrl}/auth/v1/user`);
    expect(fetchRequest(2).headers.get("authorization")).toBe("Bearer new-access-token");
    expect(fetchAuth).toHaveBeenCalledTimes(3);
  });

  it("preserves the rotated session on a volunteer's coordinator-only redirect", async () => {
    fetchAuth
      .mockResolvedValueOnce(Response.json(renewedSession()))
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(
        Response.json({ id: user.id, full_name: "Test Volunteer", role: "volunteer" }),
      );

    const response = await proxy(sessionRequest("/reports", storedSession(-600)));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${appUrl}/dashboard`);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe("");
    expect(response.cookies.get(cookieName)?.value).toBeTruthy();
    expect(fetchRequest(1).headers.get("authorization")).toBe("Bearer new-access-token");
    const profile = fetchRequest(2);
    expect(new URL(profile.url).pathname).toBe("/rest/v1/users");
    expect(new URL(profile.url).searchParams.get("id")).toBe(`eq.${user.id}`);
    expect(profile.headers.get("authorization")).toBe("Bearer new-access-token");
    expect(fetchAuth).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["/dashboard", "refresh_token_not_found"],
    ["/reports", "refresh_token_already_used"],
  ])(
    "clears expired cookies and protects %s when Auth rejects refresh (%s)",
    async (path, code) => {
      fetchAuth.mockResolvedValueOnce(authError(code, 400));

      const response = await proxy(sessionRequest(path, storedSession(-600)));

      await expectLoginRedirect(response);
      expect(fetchAuth).toHaveBeenCalledOnce();
      expect(fetchRequest(0).url).toBe(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`);
      expect(response.cookies.get(cookieName)).toMatchObject({ value: "", maxAge: 0 });
    },
  );

  it("clears a revoked session even if the stored access token is unexpired", async () => {
    fetchAuth.mockResolvedValueOnce(authError("session_not_found", 403));

    const response = await proxy(sessionRequest("/reports", storedSession(3600)));

    await expectLoginRedirect(response);
    expect(fetchAuth).toHaveBeenCalledOnce();
    expect(fetchRequest(0).url).toBe(`${supabaseUrl}/auth/v1/user`);
    expect(response.cookies.get(cookieName)).toMatchObject({ value: "", maxAge: 0 });
  });

  it.each([
    ["rejects an invalid access token", "bad_jwt", 401],
    ["blocks access during an Auth outage", "unexpected_failure", 503],
  ])("%s without looking up a staff role", async (_title, code, status) => {
    fetchAuth.mockResolvedValueOnce(authError(code, status));
    await expectLoginRedirect(await proxy(sessionRequest("/reports", storedSession(3600))));
    expect(fetchAuth).toHaveBeenCalledOnce();
    expect(fetchRequest(0).url).toBe(`${supabaseUrl}/auth/v1/user`);
  });

  it("rejects a malformed session cookie without contacting Supabase", async () => {
    await expectLoginRedirect(await proxy(sessionRequest("/dashboard", { user })));
    expect(fetchAuth).not.toHaveBeenCalled();
  });

  it("denies access if Auth verification fails after issuing refreshed tokens", async () => {
    fetchAuth
      .mockResolvedValueOnce(Response.json(renewedSession()))
      .mockResolvedValueOnce(authError("session_not_found", 403));

    const response = await proxy(sessionRequest("/reports", storedSession(-600)));

    await expectLoginRedirect(response);
    expect(response.cookies.get(cookieName)).toMatchObject({ value: "", maxAge: 0 });
    expect(fetchAuth).toHaveBeenCalledTimes(2);
    expect(fetchRequest(1).headers.get("authorization")).toBe("Bearer new-access-token");
  });
});
