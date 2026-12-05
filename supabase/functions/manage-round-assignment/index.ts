/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { createAssignmentHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {
    auth: { autoRefreshToken: false, persistSession: false },
  },
);
Deno.serve(
  createAssignmentHandler({
    allowedOrigins: (Deno.env.get("ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (id) => admin.from("users").select("role").eq("id", id).maybeSingle(),
    assign: (args) => admin.rpc("assign_round_households", args),
    // Shared durable throttling remains an explicit deployment dependency; no local limiter.
  }),
);
