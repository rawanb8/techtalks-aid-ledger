/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { durableMutationLimit } from "../_shared/mutation-rate-limit.ts";
import { parseAllowedOrigins } from "../_shared/origin-policy.ts";
import { createRegistrationHandler } from "./handler.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

Deno.serve(
  createRegistrationHandler({
    allowedOrigins: parseAllowedOrigins(Deno.env.get("ALLOWED_ORIGINS")),
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (userId) => admin.from("users").select("role").eq("id", userId).maybeSingle(),
    register: (args) =>
      admin.rpc(
        args.p_idempotency_key ? "register_beneficiary_keyed" : "register_beneficiary_atomic",
        args,
      ),
    recover: (args) => admin.rpc("recover_registration_receipt", args),
    cancel: (args) => admin.rpc("cancel_registration_request", args),
    rateLimit: durableMutationLimit((fn, args) => admin.rpc(fn, args), "register"),
  }),
);
