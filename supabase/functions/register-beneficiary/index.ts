/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";
import { createRegistrationHandler } from "./handler.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

Deno.serve(
  createRegistrationHandler({
    verifyUser: (token) => admin.auth.getUser(token),
    findStaff: (userId) => admin.from("users").select("role").eq("id", userId).maybeSingle(),
    register: (args) => admin.rpc("register_beneficiary_atomic", args),
  }),
);
