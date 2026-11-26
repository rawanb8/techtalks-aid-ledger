import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "./config";

export function getSupabaseBrowserClient() {
  const { url, publicKey } = getSupabasePublicConfig();
  return createBrowserClient(url, publicKey);
}
