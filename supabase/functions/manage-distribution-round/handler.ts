import { isRecord } from "../_shared/distribution-creation.ts";
import { readDistributionBody } from "../_shared/distribution-http.ts";
import {
  parseRoundManagementInput,
  parseRoundManagementResult,
  roundManagementMessages,
  type RoundManagementCode,
  type RoundManagementResponse,
} from "../_shared/round-management.ts";
import { databaseFailure, type CreationDependencies } from "../create-distribution/handler.ts";

export interface RoundManagementDependencies extends Pick<
  CreationDependencies,
  "verifyUser" | "findStaff" | "allowedOrigins" | "rateLimit"
> {
  transition(args: {
    p_round_id: string;
    p_status: string;
    p_actor: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
  item(args: {
    p_round_id: string;
    p_action: "create" | "update" | "delete";
    p_item_id: string | null;
    p_item_name: string | null;
    p_quantity_per_family: number | null;
    p_actor: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
}
function managementFailure(error: unknown): [number, RoundManagementCode] {
  if (isRecord(error)) {
    if (error.code === "23505") return [409, "ITEM_ALREADY_EXISTS"];
    let reason: unknown;
    try {
      reason = typeof error.details === "string" ? JSON.parse(error.details)?.reason : undefined;
    } catch {
      /* unknown detail */
    }
    if (error.code === "AL404")
      return [404, reason === "item_not_found" ? "ITEM_NOT_FOUND" : "ROUND_NOT_FOUND"];
    if (error.code === "AL409" && reason === "transition_not_allowed")
      return [409, "ROUND_TRANSITION_NOT_ALLOWED"];
    if (error.code === "AL409" && reason === "items_locked") return [409, "ROUND_ITEMS_LOCKED"];
    if (error.code === "PGRST202") return [503, "SERVICE_UNAVAILABLE"];
  }
  const mapped = databaseFailure(error, []);
  return ["INVALID_INPUT", "FORBIDDEN", "SERVICE_UNAVAILABLE"].includes(mapped.error.code)
    ? [mapped.status, mapped.error.code as RoundManagementCode]
    : [500, "INTERNAL"];
}

export function createRoundManagementHandler(deps: RoundManagementDependencies) {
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
    const respond = (body: RoundManagementResponse, status: number, extra = {}) =>
      Response.json(body, { status, headers: { ...headers, ...extra } });
    const fail = (status: number, code: RoundManagementCode, extra = {}) =>
      respond(
        { success: false, error: { code, message: roundManagementMessages[code] } },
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
      if (
        auth.error?.status === 0 ||
        auth.error?.status === 429 ||
        (auth.error?.status ?? 0) >= 500
      )
        return fail(503, "SERVICE_UNAVAILABLE");
      if (auth.error || !auth.data.user) return fail(401, "SIGN_IN_REQUIRED");
      const actor = auth.data.user.id;
      const staff = await deps.findStaff(actor);
      if (staff.error) return fail(503, "SERVICE_UNAVAILABLE");
      if (staff.data?.role !== "coordinator") return fail(403, "FORBIDDEN");
      if (
        new URL(req.url).searchParams.size ||
        req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
      )
        return fail(400, "INVALID_INPUT");
      const body = await readDistributionBody(req);
      if (!body.valid)
        return fail(body.status, body.status === 413 ? "PAYLOAD_TOO_LARGE" : "INVALID_INPUT");
      const input = parseRoundManagementInput(body.body);
      if (!input) return fail(400, "INVALID_INPUT");
      if (deps.rateLimit) {
        const limit = await deps.rateLimit(actor);
        if (!limit.allowed) {
          const retryAfter = Math.max(1, Math.ceil(limit.retryAfter));
          if (!Number.isSafeInteger(retryAfter)) return fail(503, "SERVICE_UNAVAILABLE");
          return fail(429, "RATE_LIMITED", { "Retry-After": String(retryAfter) });
        }
      }
      const result =
        input.action === "transition"
          ? await deps.transition({
              p_round_id: input.round_id,
              p_status: input.status,
              p_actor: actor,
            })
          : await deps.item({
              p_round_id: input.round_id,
              p_action:
                input.action === "create_item"
                  ? "create"
                  : input.action === "update_item"
                    ? "update"
                    : "delete",
              p_item_id: input.action === "create_item" ? null : input.item_id,
              p_item_name: input.action === "delete_item" ? null : input.item_name,
              p_quantity_per_family:
                input.action === "delete_item" ? null : input.quantity_per_family,
              p_actor: actor,
            });
      if (result.error) {
        const [status, code] = managementFailure(result.error);
        return fail(status, code);
      }
      const receipt = parseRoundManagementResult(result.data, input);
      if (!receipt) return fail(500, "INTERNAL");
      return respond({ success: true, data: receipt }, 200);
    } catch {
      // No sensitive input or raw errors are logged; uncertain mutations require readback.
      return fail(503, "SERVICE_UNAVAILABLE");
    }
  };
}
