/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { createPickupStatusHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);
Deno.serve(
  createPickupStatusHandler({
    allowedOrigins: (Deno.env.get("ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (id) => admin.from("users").select("role").eq("id", id).maybeSingle(),
    rateLimit: (actor, operation) =>
      admin.rpc("consume_pickup_rate_limit", { p_actor: actor, p_operation: operation }),
    readStatus: (args) => admin.rpc("read_pickup_status", args),
  }),
);
