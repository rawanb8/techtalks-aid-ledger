import {
  isRecord,
  isUuid,
  parseCreationInput,
  parseCreateReceipt,
  type CreationError,
  type CreationErrorCode,
  type CreateDistributionResponse,
} from "../_shared/distribution-creation.ts";

export interface CreationDependencies {
  verifyUser(
    token: string,
  ): Promise<{ data: { user: { id: string } | null }; error: { status?: number } | null }>;
  findStaff(id: string): PromiseLike<{ data: { role: string } | null; error: unknown }>;
  create(args: {
    p_name: string;
    p_distribution_date: string;
    p_beneficiary_ids: string[];
    p_actor: string;
    p_idempotency_key: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
  allowedOrigins: string[];
  /** Connect only a shared, durable limiter. No process-local fallback. */
  rateLimit?: (actor: string) => Promise<{ allowed: boolean; retryAfter: number }>;
}
const messages: Record<CreationErrorCode, string> = {
  INVALID_INPUT: "Review the round name, date, household selection and request key.",
  SIGN_IN_REQUIRED: "Sign in again to create a distribution round.",
  FORBIDDEN: "Only coordinators can create distribution rounds.",
  METHOD_NOT_ALLOWED: "Use POST for this operation.",
  HOUSEHOLDS_NOT_ELIGIBLE: "Some households cannot be assigned.",
  IDEMPOTENCY_KEY_REUSED:
    "This request key was already used with different input. Reconcile the earlier request.",
  PAYLOAD_TOO_LARGE: "The request exceeds 64 KiB.",
  RATE_LIMITED: "Too many requests. Wait before retrying.",
  INTERNAL: "The creation outcome could not be verified. Reconcile using the original request key.",
  SERVICE_UNAVAILABLE: "The service is unavailable. Reconcile using the original request key.",
};
export function databaseFailure(
  error: unknown,
  requestedIds: string[],
): { status: number; error: CreationError } {
  let code: CreationErrorCode = "INTERNAL",
    status = 500;
  let details: CreationError["details"];
  if (isRecord(error)) {
    if (error.code === "AL400") {
      code = "INVALID_INPUT";
      status = 400;
    } else if (error.code === "AL403") {
      code = "FORBIDDEN";
      status = 403;
    } else if (
      ["40001", "40P01", "55P03", "57014", "PGRST000", "PGRST001", "PGRST002"].includes(
        String(error.code),
      )
    ) {
      code = "SERVICE_UNAVAILABLE";
      status = 503;
    } else if (error.code === "AL409" && typeof error.details === "string") {
      try {
        const detail: unknown = JSON.parse(error.details);
        if (isRecord(detail) && detail.reason === "idempotency_key_reused") {
          code = "IDEMPOTENCY_KEY_REUSED";
          status = 409;
        } else if (
          isRecord(detail) &&
          detail.reason === "households_not_eligible" &&
          Array.isArray(detail.rejected) &&
          detail.rejected.length > 0 &&
          detail.rejected.length <= 1000
        ) {
          const rejected: NonNullable<CreationError["details"]>["rejected"] = [];
          for (const row of detail.rejected) {
            if (
              !isRecord(row) ||
              !isUuid(row.beneficiary_id) ||
              !requestedIds.includes(row.beneficiary_id) ||
              !["not_found", "household_inactive", "household_duplicate"].includes(
                String(row.reason),
              )
            )
              throw new Error("Invalid detail");
            rejected.push({
              beneficiary_id: row.beneficiary_id,
              reason: row.reason as (typeof rejected)[number]["reason"],
            });
          }
          code = "HOUSEHOLDS_NOT_ELIGIBLE";
          status = 409;
          details = { rejected };
        }
      } catch {
        /* Unrecognized database details fail closed. */
      }
    }
  }
  return { status, error: { code, message: messages[code], ...(details ? { details } : {}) } };
}

export function createDistributionHandler(deps: CreationDependencies) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("Origin");
    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "authorization, apikey, content-type, x-client-info, idempotency-key",
      "Access-Control-Expose-Headers": "Retry-After",
      ...(origin && deps.allowedOrigins.includes(origin)
        ? { "Access-Control-Allow-Origin": origin }
        : {}),
    };
    const respond = (body: CreateDistributionResponse, status: number, extra = {}) =>
      Response.json(body, { status, headers: { ...headers, ...extra } });
    const fail = (status: number, code: CreationErrorCode, extra = {}) =>
      respond({ success: false, error: { code, message: messages[code] } }, status, extra);
    if (origin && !deps.allowedOrigins.includes(origin)) return fail(403, "FORBIDDEN");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED", { Allow: "POST, OPTIONS" });
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return fail(401, "SIGN_IN_REQUIRED");
    try {
      const auth = await deps.verifyUser(token);
      if (auth.error?.status === 0 || (auth.error?.status ?? 0) >= 500)
        return fail(503, "SERVICE_UNAVAILABLE");
      if (auth.error || !auth.data.user) return fail(401, "SIGN_IN_REQUIRED");
      const actor = auth.data.user.id;
      const staff = await deps.findStaff(actor);
      if (staff.error) return fail(503, "SERVICE_UNAVAILABLE");
      if (staff.data?.role !== "coordinator") return fail(403, "FORBIDDEN");
      if (deps.rateLimit) {
        const limit = await deps.rateLimit(actor);
        if (!limit.allowed)
          return fail(429, "RATE_LIMITED", {
            "Retry-After": String(Math.max(1, Math.ceil(limit.retryAfter))),
          });
      }
      const key = req.headers.get("Idempotency-Key");
      if (
        !isUuid(key) ||
        req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
      )
        return fail(400, "INVALID_INPUT");
      const cap = 64 * 1024;
      if (Number(req.headers.get("Content-Length")) > cap) return fail(413, "PAYLOAD_TOO_LARGE");
      // Bound bytes while streaming, including requests without Content-Length.
      const reader = req.body?.getReader();
      let size = 0,
        raw = "";
      const decoder = new TextDecoder("utf-8", { fatal: true });
      try {
        if (reader) {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > cap) {
              await reader.cancel();
              return fail(413, "PAYLOAD_TOO_LARGE");
            }
            raw += decoder.decode(value, { stream: true });
          }
        }
        raw += decoder.decode();
      } catch {
        return fail(400, "INVALID_INPUT");
      }
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return fail(400, "INVALID_INPUT");
      }
      const input = parseCreationInput(body);
      if (!input) return fail(400, "INVALID_INPUT");
      const result = await deps.create({
        p_name: input.name,
        p_distribution_date: input.distribution_date,
        p_beneficiary_ids: input.beneficiary_ids,
        p_actor: actor,
        p_idempotency_key: key,
      });
      if (result.error) {
        const failure = databaseFailure(result.error, input.beneficiary_ids);
        return respond({ success: false, error: failure.error }, failure.status);
      }
      const receipt = parseCreateReceipt(result.data);
      if (!receipt) return fail(500, "INTERNAL");
      return respond({ success: true, data: receipt }, receipt.replayed ? 200 : 201);
    } catch {
      return fail(503, "SERVICE_UNAVAILABLE");
    }
  };
}
