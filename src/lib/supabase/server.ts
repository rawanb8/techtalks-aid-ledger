import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { getSupabasePublicConfig } from "./config";

export async function verifySupabaseUser(cookieMethods: CookieMethodsServer) {
  try {
    const { url, publicKey } = getSupabasePublicConfig();
    const supabase = createServerClient(url, publicKey, { cookies: cookieMethods });

    // Auth checks that the underlying session still exists, even for an unexpired JWT.
    const { data, error } = await supabase.auth.getUser();
    return error ? null : data.user;
  } catch {
    return null;
  }
}
