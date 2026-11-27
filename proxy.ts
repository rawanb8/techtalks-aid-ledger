import type { CookieMethodsServer } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ROUTES, type AppRoute } from "@/src/config/routes";
import { readStaffSessionFromCookies } from "@/src/lib/auth/server";
import { getActiveNavItem } from "@/src/lib/navigation";
import { verifySupabaseUser } from "@/src/lib/supabase/server";

export async function proxy(request: NextRequest) {
  const authResponse = new NextResponse();
  const cookieMethods: CookieMethodsServer = {
    getAll: () => request.cookies.getAll(),
    setAll(cookiesToSet, headers) {
      for (const { name, value, options } of cookiesToSet) {
        request.cookies.set(name, value);
        authResponse.cookies.set(name, value, options);
      }
      for (const [name, value] of Object.entries(headers)) {
        authResponse.headers.set(name, value);
      }
    },
  };

  const route = getActiveNavItem(request.nextUrl.pathname);
  let redirectTo: AppRoute | undefined;
  if (route && !route.roles.includes("volunteer")) {
    // Reject unauthorized visits before Next.js can stream the page shell.
    const staff = await readStaffSessionFromCookies(cookieMethods);
    if (!staff) redirectTo = ROUTES.login;
    else if (!route.roles.includes(staff.role)) redirectTo = ROUTES.dashboard;
  } else if (!(await verifySupabaseUser(cookieMethods))) {
    redirectTo = ROUTES.login;
  }

  const response = redirectTo
    ? NextResponse.redirect(new URL(redirectTo, request.url))
    : NextResponse.next({ request });

  for (const cookie of authResponse.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  for (const name of ["cache-control", "expires", "pragma"]) {
    const value = authResponse.headers.get(name);
    if (value) response.headers.set(name, value);
  }
  if (!response.headers.has("cache-control")) {
    response.headers.set("cache-control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/beneficiaries/:path*",
    "/duplicates/:path*",
    "/distributions/:path*",
    "/verify/:path*",
    "/reports/:path*",
  ],
};
