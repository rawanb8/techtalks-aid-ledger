/// <reference lib="deno.ns" />
// API-04 entrypoint. Logic and tests: handler.ts, tests/unit/review-duplicate-handler.test.ts.
import { createClient } from "@supabase/supabase-js";
import { durableMutationLimit } from "../_shared/mutation-rate-limit.ts";
import { parseAllowedOrigins } from "../_shared/origin-policy.ts";
import { createReviewDuplicateHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

// CORS (AID-229): browser origins must be listed in the ALLOWED_ORIGINS secret
// (comma-separated, exact). Other origins get 403, like every browser endpoint.
Deno.serve(
  createReviewDuplicateHandler({
    allowedOrigins: parseAllowedOrigins(Deno.env.get("ALLOWED_ORIGINS")),
    verifyUser: (token) => admin.auth.getUser(token),
    review: (args) => admin.rpc("review_duplicate", args),
    rateLimit: durableMutationLimit((fn, args) => admin.rpc(fn, args), "review_duplicate"),
  }),
);
