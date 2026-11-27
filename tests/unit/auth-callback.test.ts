// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "../../app/auth/callback/route";
import { createSupabaseServerClient } from "../../src/lib/supabase/server";

vi.mock("../../src/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

const clientFactory = vi.mocked(createSupabaseServerClient);
const exchangeCodeForSession = vi.fn();
const signOut = vi.fn();
const getUser = vi.fn();
const single = vi.fn();
const eq = vi.fn(() => ({ single }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));

const verifierCookie = "sb-test-auth-token-code-verifier";
const sessionCookie = "sb-test-auth-token.0";
const cookieOptions = { path: "/", sameSite: "lax", maxAge: 3600 } as const;

function callback(query: string) {
  return GET(
    new NextRequest(`http://localhost:3000/auth/callback${query}`, {
      headers: { cookie: `${verifierCookie}=test-verifier` },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: null });
  single.mockResolvedValue({ data: { id: "staff-id", full_name: "Layla", role: "volunteer" } });

  clientFactory.mockImplementation((cookies) => {
    exchangeCodeForSession.mockImplementation(async () => {
      await cookies.setAll?.(
        [
          { name: verifierCookie, value: "", options: { ...cookieOptions, maxAge: 0 } },
          { name: sessionCookie, value: "test-session", options: cookieOptions },
        ],
        {},
      );
      return { data: { session: {} }, error: null };
    });
    signOut.mockImplementation(async () => {
      await cookies.setAll?.(
        [{ name: sessionCookie, value: "", options: { ...cookieOptions, maxAge: 0 } }],
        {},
      );
      return { error: null };
    });
    return { auth: { exchangeCodeForSession, getUser, signOut }, from } as unknown as ReturnType<
      typeof createSupabaseServerClient
    >;
  });
});

describe("Google OAuth callback", () => {
  it.each(["volunteer", "coordinator"])(
    "creates a cookie-backed session for a %s",
    async (role) => {
      single.mockResolvedValue({ data: { id: "staff-id", full_name: "Layla", role } });
      const response = await callback("?code=test-code&next=https://outside.example");

      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/dashboard");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(await clientFactory.mock.calls[0][0].getAll()).toEqual([
        { name: verifierCookie, value: "test-verifier" },
      ]);
      expect(exchangeCodeForSession).toHaveBeenCalledWith("test-code");
      expect(getUser).toHaveBeenCalled();
      expect(from).toHaveBeenCalledWith("users");
      expect(eq).toHaveBeenCalledWith("id", "staff-id");
      expect(response.cookies.get(sessionCookie)).toMatchObject({
        value: "test-session",
        ...cookieOptions,
      });
      expect(response.cookies.get(verifierCookie)?.maxAge).toBe(0);
      expect(signOut).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["?error=access_denied&error_description=private-details&code=ignored", "cancelled"],
    ["?error_code=unexpected_failure&code=ignored", "failed"],
    ["?next=//outside.example", "failed"],
  ])("rejects %s before creating a client", async (query, status) => {
    const response = await callback(query);

    expect(response.headers.get("location")).toBe(`/login?google=${status}`);
    expect(clientFactory).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toEqual([]);
  });

  it("handles a failed code exchange without authorizing or signing out an existing session", async () => {
    exchangeCodeForSession.mockResolvedValueOnce({ data: { session: null }, error: new Error() });

    const response = await callback("?code=invalid-code");

    expect(response.headers.get("location")).toBe("/login?google=failed");
    expect(getUser).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toEqual([]);
  });

  it.each([false, true])("clears a denied session even if sign-out fails (%s)", async (fails) => {
    single.mockResolvedValue({ data: null, error: new Error("profile unavailable") });
    if (fails) signOut.mockRejectedValueOnce(new Error("sign-out unavailable"));

    const response = await callback("?code=test-code&next=https://outside.example");

    expect(response.headers.get("location")).toBe("/login?google=denied");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(response.cookies.get(sessionCookie)).toMatchObject({ value: "", maxAge: 0, path: "/" });
    expect(response.cookies.get(verifierCookie)?.maxAge).toBe(0);
  });
});
