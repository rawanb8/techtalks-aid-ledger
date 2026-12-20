/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { durableMutationLimit } from "../_shared/mutation-rate-limit.ts";
import { createLifecycleHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {
    auth: { autoRefreshToken: false, persistSession: false },
  },
);

Deno.serve(
  createLifecycleHandler({
    allowedOrigins: (
      Deno.env.get("BENEFICIARY_LIFECYCLE_ORIGINS") ??
      Deno.env.get("ALLOWED_ORIGINS") ??
      ""
    )
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (id) => admin.from("users").select("role").eq("id", id).maybeSingle(),
    change: (args) => admin.rpc("change_beneficiary_status", args),
    rateLimit: durableMutationLimit((fn, args) => admin.rpc(fn, args), "change_status"),
  }),
);
