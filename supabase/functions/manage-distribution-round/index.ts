/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { createRoundManagementHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {
    auth: { autoRefreshToken: false, persistSession: false },
  },
);
Deno.serve(
  createRoundManagementHandler({
    allowedOrigins: (Deno.env.get("ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (id) => admin.from("users").select("role").eq("id", id).maybeSingle(),
    transition: (args) => admin.rpc("transition_distribution_round", args),
    item: (args) => admin.rpc("manage_round_item", args),
    // Shared durable distribution throttling remains a deployment dependency; no new rate.
  }),
);
