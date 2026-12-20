/// <reference lib="deno.ns" />
// API-04 entrypoint. Logic and tests: handler.ts, tests/unit/review-duplicate-handler.test.ts.
import { createClient } from "@supabase/supabase-js";
import { durableMutationLimit } from "../_shared/mutation-rate-limit.ts";
import { createReviewDuplicateHandler } from "./handler.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

// CORS. By default any origin may call (requests are authorized by the user's
// Bearer token, not cookies). To restrict it, set the ALLOWED_ORIGINS secret to
// a comma-separated list, e.g. "http://localhost:3000,https://aidledger.vercel.app".
Deno.serve(
  createReviewDuplicateHandler({
    allowedOrigins: (Deno.env.get("ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    verifyUser: (token) => admin.auth.getUser(token),
    review: (args) => admin.rpc("review_duplicate", args),
    rateLimit: durableMutationLimit((fn, args) => admin.rpc(fn, args), "review_duplicate"),
  }),
);
