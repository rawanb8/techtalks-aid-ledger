/// <reference lib="deno.ns" />
// API-04 — Duplicate review decision (TDD 5.2). Coordinators only.
// POST { review_id: uuid, decision: "confirmed" | "dismissed" }
// The role check, row lock and status updates happen in the SQL function
// public.review_duplicate, so a second decision on the same review gets 409.
// Full npm specifier so this file also works when pasted into the Dashboard editor.
import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISIONS = ["confirmed", "dismissed"];

/** SQL error codes raised by public.review_duplicate, mapped to API-04 responses. */
const SQL_ERRORS: Record<string, { status: number; error: string }> = {
  AL400: { status: 400, error: "Invalid review ID or decision" },
  AL403: { status: 403, error: "You do not have permission to perform this action." },
  AL404: { status: 404, error: "Review not found" },
  AL409: { status: 409, error: "This review has already been resolved" },
};

function respond(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return respond({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    // 1. Verify the authenticated Supabase user.
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) {
      return respond({ success: false, error: "Authentication required" }, 401);
    }

    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) {
      return respond({ success: false, error: "Invalid session" }, 401);
    }

    // 2. Validate the request.
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return respond({ success: false, error: "Invalid JSON body" }, 400);
    }

    const input = (body && typeof body === "object" && !Array.isArray(body))
      ? body as Record<string, unknown>
      : {};

    if (
      typeof input.review_id !== "string" || !UUID_PATTERN.test(input.review_id) ||
      typeof input.decision !== "string" || !DECISIONS.includes(input.decision)
    ) {
      return respond({ success: false, error: "Invalid review ID or decision" }, 400);
    }

    // 3. Decide atomically. The SQL function re-checks that the caller is a coordinator.
    const { data, error } = await admin.rpc("review_duplicate", {
      p_review_id: input.review_id,
      p_decision: input.decision,
      p_reviewer: authData.user.id,
    });

    if (error) {
      const known = SQL_ERRORS[error.code ?? ""];
      if (known) return respond({ success: false, error: known.error }, known.status);
      console.error("Duplicate review failed:", error);
      return respond({ success: false, error: "Unexpected server error" }, 500);
    }

    return respond({ success: true, data }, 200);
  } catch (error) {
    console.error("Unexpected error:", error);
    return respond({ success: false, error: "Unexpected server error" }, 500);
  }
});
