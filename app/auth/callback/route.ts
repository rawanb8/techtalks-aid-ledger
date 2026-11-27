import { NextResponse, type NextRequest } from "next/server";

import { ROUTES } from "@/src/config/routes";
import { readStaffSession } from "@/src/lib/auth/server";
import { createSupabaseServerClient } from "@/src/lib/supabase/server";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const providerError = params.get("error");
  const code = params.get("code");
  const response = new NextResponse(null, {
    status: 303,
    headers: {
      Location: `${ROUTES.login}?google=${providerError === "access_denied" ? "cancelled" : "failed"}`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });

  if (params.has("error") || params.has("error_code") || !code) return response;

  try {
    const supabase = createSupabaseServerClient({
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    });

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.session) {
      if (await readStaffSession(supabase)) {
        response.headers.set("Location", ROUTES.dashboard);
        return response;
      }

      response.headers.set("Location", `${ROUTES.login}?google=denied`);
      await supabase.auth.signOut({ scope: "local" });
    }
  } catch {
    // The redirect only carries a fixed status for the login page.
  }

  // Never send a newly issued cookie after a failed exchange or denied staff check.
  // Expire any cookies still staged if sign-out could not clear them.
  for (const cookie of response.cookies.getAll()) {
    if (cookie.value) response.cookies.set({ ...cookie, value: "", maxAge: 0 });
  }
  return response;
}
