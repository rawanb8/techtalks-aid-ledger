/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { createDistributionHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {
    auth: { autoRefreshToken: false, persistSession: false },
  },
);
Deno.serve(
  createDistributionHandler({
    allowedOrigins: (Deno.env.get("ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (id) => admin.from("users").select("role").eq("id", id).maybeSingle(),
    create: (args) => admin.rpc("create_distribution_round", args),
    // No shared limiter exists in this repository. Deployment dependency: docs/AID-128-creation.md.
  }),
);
