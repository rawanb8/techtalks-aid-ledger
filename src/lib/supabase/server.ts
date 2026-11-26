import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { getSupabasePublicConfig } from "./config";

export function createSupabaseServerClient(cookieMethods: CookieMethodsServer) {
  const { url, publicKey } = getSupabasePublicConfig();
  return createServerClient(url, publicKey, { cookies: cookieMethods });
}

export async function verifySupabaseUser(cookieMethods: CookieMethodsServer) {
  try {
    const supabase = createSupabaseServerClient(cookieMethods);

    // Auth checks that the underlying session still exists, even for an unexpired JWT.
    const { data, error } = await supabase.auth.getUser();
    return error ? null : data.user;
  } catch {
    return null;
  }
}
