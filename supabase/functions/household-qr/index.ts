/// <reference lib="deno.ns" />
// AID-226 entrypoint. Logic and tests: handler.ts, tests/unit/household-qr.test.ts.
import { createClient } from "@supabase/supabase-js";
import { durableMutationLimit } from "../_shared/mutation-rate-limit.ts";
import { parseAllowedOrigins } from "../_shared/origin-policy.ts";
import { createHouseholdQrHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

Deno.serve(
  createHouseholdQrHandler({
    allowedOrigins: parseAllowedOrigins(Deno.env.get("ALLOWED_ORIGINS")),
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (userId) => admin.from("users").select("role").eq("id", userId).maybeSingle(),
    rateLimit: durableMutationLimit((fn, args) => admin.rpc(fn, args), "qr_retrieval"),
    retrieve: (args) => admin.rpc("retrieve_household_qr", args),
  }),
);
