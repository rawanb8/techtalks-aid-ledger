/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { createRoundReportHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const publicKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

Deno.serve((req) => {
  // Per-request client: the database independently checks this caller's auth.uid().
  // Never share session state across requests or substitute a service-role client.
  const client = createClient(url, publicKey, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  return createRoundReportHandler({
    allowedOrigins,
    verifyUser: (token) => client.auth.getUser(token),
    findStaff: (id) => client.from("users").select("role").eq("id", id).maybeSingle(),
    report: (args) => client.rpc("distribution_round_report", args),
    // No configured shared durable limiter; no process-local fallback or invented rate.
  })(req);
});
