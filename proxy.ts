import { NextResponse, type NextRequest } from "next/server";
import { ROUTES } from "@/src/config/routes";
import { verifySupabaseUser } from "@/src/lib/supabase/server";

export async function proxy(request: NextRequest) {
  const authResponse = new NextResponse();
  const user = await verifySupabaseUser({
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
  });

  const response = user
    ? NextResponse.next({ request })
    : NextResponse.redirect(new URL(ROUTES.login, request.url));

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
