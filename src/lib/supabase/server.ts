import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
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

export async function requireAuthenticatedUser() {
  await connection();
  const cookieStore = await cookies();
  const user = await verifySupabaseUser({ getAll: () => cookieStore.getAll() });
  if (!user) redirect("/login");
  return user;
}
