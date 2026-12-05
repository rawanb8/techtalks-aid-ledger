import { isRecord } from "../_shared/distribution-creation.ts";
import { readDistributionBody } from "../_shared/distribution-http.ts";
import {
  assignmentMessages,
  parseAssignmentInput,
  parseAssignReceipt,
  type AssignmentCode,
  type AssignmentError,
  type AssignmentResponse,
} from "../_shared/round-assignment.ts";
import { databaseFailure, type CreationDependencies } from "../create-distribution/handler.ts";

export interface AssignmentDependencies extends Pick<
  CreationDependencies,
  "verifyUser" | "findStaff" | "allowedOrigins" | "rateLimit"
> {
  assign(args: {
    p_round_id: string;
    p_beneficiary_ids: string[];
    p_actor: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
}
export function assignmentDatabaseFailure(
  error: unknown,
  requested: string[],
): { status: number; error: AssignmentError } {
  if (isRecord(error) && error.code === "AL404")
    return {
      status: 404,
      error: { code: "ROUND_NOT_FOUND", message: assignmentMessages.ROUND_NOT_FOUND },
    };
  if (isRecord(error) && error.code === "AL409" && typeof error.details === "string") {
    try {
      const detail: unknown = JSON.parse(error.details);
      if (isRecord(detail) && detail.reason === "round_not_assignable")
        return {
          status: 409,
          error: { code: "ROUND_NOT_ASSIGNABLE", message: assignmentMessages.ROUND_NOT_ASSIGNABLE },
        };
    } catch {
      /* Shared mapper fails closed. */
    }
  }
  const mapped = databaseFailure(error, requested);
  const code = mapped.error.code === "IDEMPOTENCY_KEY_REUSED" ? "INTERNAL" : mapped.error.code;
  return {
    status: code === "INTERNAL" ? 500 : mapped.status,
    error: {
      code,
      message: assignmentMessages[code],
      ...(mapped.error.details ? { details: mapped.error.details } : {}),
    },
  };
}
export function createAssignmentHandler(deps: AssignmentDependencies) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("Origin");
    const headers = {
      "Cache-Control": "no-store",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Expose-Headers": "Retry-After",
      ...(origin && deps.allowedOrigins.includes(origin)
        ? { "Access-Control-Allow-Origin": origin }
        : {}),
    };
    const respond = (body: AssignmentResponse, status: number, extra = {}) =>
      Response.json(body, { status, headers: { ...headers, ...extra } });
    const fail = (status: number, code: AssignmentCode, extra = {}) =>
      respond(
        { success: false, error: { code, message: assignmentMessages[code] } },
        status,
        extra,
      );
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
      if (
        req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
      )
        return fail(400, "INVALID_INPUT");
      const body = await readDistributionBody(req);
      if (!body.valid)
        return fail(body.status, body.status === 413 ? "PAYLOAD_TOO_LARGE" : "INVALID_INPUT");
      const input = parseAssignmentInput(body.body);
      if (!input) return fail(400, "INVALID_INPUT");
      const result = await deps.assign({
        p_round_id: input.round_id,
        p_beneficiary_ids: input.beneficiary_ids,
        p_actor: actor,
      });
      if (result.error) {
        const failure = assignmentDatabaseFailure(result.error, input.beneficiary_ids);
        return respond({ success: false, error: failure.error }, failure.status);
      }
      const receipt = parseAssignReceipt(result.data, input);
      if (!receipt) return fail(500, "INTERNAL");
      return respond({ success: true, data: receipt }, 200);
    } catch {
      return fail(503, "SERVICE_UNAVAILABLE");
    }
  };
}
