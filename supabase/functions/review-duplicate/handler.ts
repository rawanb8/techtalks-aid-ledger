// API-04: Duplicate review decision (TDD 5.2). Coordinators only.
// POST { review_id: uuid, decision: "confirmed" | "dismissed" }
// The role check, row locks and status updates happen in the SQL function
// public.review_duplicate, so a second decision on the same review gets 409.
// Called from the browser with supabase.functions.invoke, so it answers the
// CORS preflight (OPTIONS) and sends CORS headers on every response.
// AID-225: failures are logged as fixed codes with a random reference only.
// AID-228: the body is capped at 4 KiB and each staff member has a durable quota.
import { readBoundedJsonBody } from "../_shared/distribution-http.ts";
import {
  RateLimitForbidden,
  retryAfterSeconds,
  type MutationRateLimit,
} from "../_shared/mutation-rate-limit.ts";
import { logSafeFailure } from "../_shared/safe-log.ts";

export const REVIEW_BODY_LIMIT = 4 * 1024;

export interface ReviewDependencies {
  verifyUser(token: string): PromiseLike<{
    data: { user: { id: string } | null };
    error: unknown;
  }>;
  review(args: {
    p_review_id: string;
    p_decision: string;
    p_reviewer: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
  /** Empty list: any origin may call (requests are authorized by Bearer token). */
  allowedOrigins: string[];
  rateLimit?: MutationRateLimit;
  log?: (line: string) => void;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISIONS = ["confirmed", "dismissed"];

/** SQL error codes raised by public.review_duplicate, mapped to API-04 responses. */
const SQL_ERRORS: Record<string, { status: number; error: string }> = {
  AL400: { status: 400, error: "Invalid review ID or decision" },
  AL403: { status: 403, error: "You do not have permission to perform this action." },
  AL404: { status: 404, error: "Review not found" },
  AL409: { status: 409, error: "This review has already been resolved" },
  AL410: {
    status: 409,
    error:
      "The matched household is already marked as a duplicate. Review it against the original household instead.",
  },
};

export function createReviewDuplicateHandler(deps: ReviewDependencies) {
  const log = deps.log ?? console.error;

  function corsHeaders(req: Request): Record<string, string> {
    const headers: Record<string, string> = {
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Max-Age": "86400",
    };
    if (deps.allowedOrigins.length === 0) {
      headers["Access-Control-Allow-Origin"] = "*";
    } else {
      const origin = req.headers.get("Origin") ?? "";
      if (deps.allowedOrigins.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
      headers["Vary"] = "Origin";
    }
    return headers;
  }

  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req);
    const respond = (body: unknown, status: number, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: {
          ...cors,
          ...extra,
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      });

    // Browser preflight: no auth, no body.
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (req.method !== "POST") {
      return respond({ success: false, error: "Method not allowed" }, 405, {
        Allow: "POST, OPTIONS",
      });
    }

    try {
      // 1. Verify the authenticated Supabase user.
      const authHeader = req.headers.get("Authorization") ?? "";
      const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
      if (!token) {
        return respond({ success: false, error: "Authentication required" }, 401);
      }

      const { data: authData, error: authError } = await deps.verifyUser(token);
      if (authError || !authData.user) {
        return respond({ success: false, error: "Invalid session" }, 401);
      }
      const reviewer = authData.user.id;

      // 2. Durable per-staff quota, before any database work on the review.
      if (deps.rateLimit) {
        let limit: { allowed: boolean; retryAfter: number };
        try {
          limit = await deps.rateLimit(reviewer);
        } catch (error) {
          if (error instanceof RateLimitForbidden) {
            return respond({ success: false, error: SQL_ERRORS.AL403.error }, 403);
          }
          logSafeFailure("review_duplicate", "rate_limit_unavailable", undefined, log);
          return respond({ success: false, error: "Service temporarily unavailable" }, 503);
        }
        if (!limit.allowed) {
          return respond(
            { success: false, error: "Too many requests. Wait before retrying." },
            429,
            {
              "Retry-After": retryAfterSeconds(limit.retryAfter),
            },
          );
        }
      }

      // 3. Validate the request (byte cap before parsing).
      const read = await readBoundedJsonBody(req, REVIEW_BODY_LIMIT);
      if (!read.valid) {
        return read.status === 413
          ? respond({ success: false, error: "Request body too large" }, 413)
          : respond({ success: false, error: "Invalid JSON body" }, 400);
      }

      const input =
        read.body && typeof read.body === "object" && !Array.isArray(read.body)
          ? (read.body as Record<string, unknown>)
          : {};

      if (
        typeof input.review_id !== "string" ||
        !UUID_PATTERN.test(input.review_id) ||
        typeof input.decision !== "string" ||
        !DECISIONS.includes(input.decision)
      ) {
        return respond({ success: false, error: "Invalid review ID or decision" }, 400);
      }

      // 4. Decide atomically. The SQL function re-checks that the caller is a coordinator.
      const { data, error } = await deps.review({
        p_review_id: input.review_id,
        p_decision: input.decision,
        p_reviewer: reviewer,
      });

      if (error) {
        const code =
          typeof error === "object" && error !== null
            ? (error as Record<string, unknown>).code
            : undefined;
        const known = typeof code === "string" ? SQL_ERRORS[code] : undefined;
        if (known) return respond({ success: false, error: known.error }, known.status);
        logSafeFailure("review_duplicate", "rpc_failed", error, log);
        return respond({ success: false, error: "Unexpected server error" }, 500);
      }

      return respond({ success: true, data }, 200);
    } catch {
      logSafeFailure("review_duplicate", "unexpected_exception", undefined, log);
      return respond({ success: false, error: "Unexpected server error" }, 500);
    }
  };
}
