// AID-204: shared contract for verify-pickup (API-10) and pickup-status
// (docs/qr-pickup-contract.md sections 3, 4, 6 and 7). One mapper turns trusted
// SQL outcomes into the fixed external envelope. SQL results, SQLSTATEs and
// household fields beyond the preview never reach the client. No logging.
import { isRecord, isUuid } from "./distribution-creation.ts";
import { readDistributionBody } from "./distribution-http.ts";

export type PickupErrorCode =
  | "INVALID_INPUT"
  | "SIGN_IN_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "STATUS_UNAVAILABLE"
  | "METHOD_NOT_ALLOWED"
  | "ROUND_INACTIVE"
  | "NOT_ASSIGNED"
  | "INELIGIBLE"
  | "ALREADY_COLLECTED"
  | "RATE_LIMITED"
  | "REQUEST_FAILED"
  | "SERVICE_UNAVAILABLE";

export const pickupMessages: Record<PickupErrorCode, string> = {
  INVALID_INPUT: "Scan a valid AidLedger code and select an active round.",
  SIGN_IN_REQUIRED: "Sign in again to continue.",
  FORBIDDEN: "Your account cannot verify this pickup.",
  NOT_FOUND: "Code or round unavailable. Check the selected round and scan again.",
  STATUS_UNAVAILABLE: "Pickup status unavailable. Ask a coordinator.",
  METHOD_NOT_ALLOWED: "Pickup service unavailable.",
  ROUND_INACTIVE: "Select an active round.",
  NOT_ASSIGNED: "Household is not assigned to this round.",
  INELIGIBLE: "Household is not eligible for this pickup. Ask a coordinator.",
  ALREADY_COLLECTED: "Aid already collected for this round.",
  RATE_LIMITED: "Too many requests. Try again shortly.",
  REQUEST_FAILED: "Unable to complete the request. Check pickup status before trying again.",
  SERVICE_UNAVAILABLE: "Service unavailable. Check pickup status before trying again.",
};

export const pickupStatusCodes: Record<PickupErrorCode, number> = {
  INVALID_INPUT: 400,
  SIGN_IN_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  STATUS_UNAVAILABLE: 404,
  METHOD_NOT_ALLOWED: 405,
  ROUND_INACTIVE: 409,
  NOT_ASSIGNED: 409,
  INELIGIBLE: 409,
  ALREADY_COLLECTED: 409,
  RATE_LIMITED: 429,
  REQUEST_FAILED: 500,
  SERVICE_UNAVAILABLE: 503,
};

export type PickupOperation = "check" | "confirm" | "status";
export type PickupInput = { qr_token: string; round_id: string; confirm?: boolean };
export type PickupError =
  | { code: "ALREADY_COLLECTED"; message: string; details: { picked_up_at: string } }
  | { code: Exclude<PickupErrorCode, "ALREADY_COLLECTED">; message: string };
export type PickupData =
  | { status: "eligible"; round_id: string; household: { family_name: string; area: string } }
  | { status: "completed"; pickup_id: string; picked_up_at: string }
  | { status: "completed"; picked_up_at: string }
  | { status: "pending" };
export type PickupResponse =
  { success: true; data: PickupData } | { success: false; error: PickupError };
export type PickupResult = { status: number; body: PickupResponse };

type RpcResult = PromiseLike<{ data: unknown; error: unknown }>;
export interface PickupDependencies {
  allowedOrigins: string[];
  verifyUser(
    token: string,
  ): Promise<{ data: { user: { id: string } | null }; error: { status?: number } | null }>;
  findStaff(id: string): PromiseLike<{ data: { role: string } | null; error: unknown }>;
  /** Shared database limiter; runs in its own transaction before the business RPC. */
  rateLimit(actor: string, operation: PickupOperation): RpcResult;
}

const failure = (code: Exclude<PickupErrorCode, "ALREADY_COLLECTED">): PickupResult => ({
  status: pickupStatusCodes[code],
  body: { success: false, error: { code, message: pickupMessages[code] } },
});

/** Server timestamp as an ISO 8601 UTC instant, or null if it is not one. */
export function toInstant(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** Exact body: qr_token and round_id UUIDs, plus boolean confirm for verify-pickup only. */
export function parsePickupInput(body: unknown, withConfirm: boolean): PickupInput | null {
  if (!isRecord(body)) return null;
  const keys = withConfirm ? ["qr_token", "round_id", "confirm"] : ["qr_token", "round_id"];
  if (Object.keys(body).length !== keys.length || !keys.every((key) => Object.hasOwn(body, key)))
    return null;
  if (!isUuid(body.qr_token) || !isUuid(body.round_id)) return null;
  if (withConfirm && typeof body.confirm !== "boolean") return null;
  return {
    qr_token: body.qr_token.toLowerCase(),
    round_id: body.round_id.toLowerCase(),
    ...(withConfirm ? { confirm: body.confirm as boolean } : {}),
  };
}

/** Trusted SQLSTATEs only; anything else is a safe generic failure. */
export function pickupDatabaseFailure(error: unknown): PickupResult {
  if (isRecord(error) && error.code === "AL400") return failure("INVALID_INPUT");
  if (isRecord(error) && error.code === "AL403") return failure("FORBIDDEN");
  return failure("REQUEST_FAILED");
}

/** Maps a verify_pickup result. `confirm` decides which success is acceptable. */
export function mapVerifyResult(data: unknown, input: PickupInput): PickupResult {
  if (!isRecord(data) || typeof data.result !== "string") return failure("REQUEST_FAILED");
  switch (data.result) {
    case "eligible": {
      const household = data.household;
      if (
        input.confirm !== false ||
        data.round_id !== input.round_id ||
        !isRecord(household) ||
        typeof household.family_name !== "string" ||
        !household.family_name.trim() ||
        typeof household.area !== "string" ||
        !household.area.trim()
      )
        return failure("REQUEST_FAILED");
      return {
        status: 200,
        body: {
          success: true,
          data: {
            status: "eligible",
            round_id: input.round_id,
            household: { family_name: household.family_name, area: household.area },
          },
        },
      };
    }
    case "completed": {
      const pickedUpAt = toInstant(data.picked_up_at);
      if (input.confirm !== true || !isUuid(data.pickup_id) || !pickedUpAt)
        return failure("REQUEST_FAILED");
      return {
        status: 201,
        body: {
          success: true,
          data: { status: "completed", pickup_id: data.pickup_id, picked_up_at: pickedUpAt },
        },
      };
    }
    case "already_collected": {
      const pickedUpAt = toInstant(data.picked_up_at);
      if (!pickedUpAt) return failure("REQUEST_FAILED");
      return {
        status: 409,
        body: {
          success: false,
          error: {
            code: "ALREADY_COLLECTED",
            message: pickupMessages.ALREADY_COLLECTED,
            details: { picked_up_at: pickedUpAt },
          },
        },
      };
    }
    case "not_found":
      return failure("NOT_FOUND");
    case "round_inactive":
      return failure("ROUND_INACTIVE");
    case "not_assigned":
      return failure("NOT_ASSIGNED");
    case "ineligible":
      return failure("INELIGIBLE");
    default:
      return failure("REQUEST_FAILED");
  }
}

/** Maps a read_pickup_status result: status and time only, never household data. */
export function mapStatusResult(data: unknown): PickupResult {
  if (!isRecord(data) || typeof data.result !== "string") return failure("REQUEST_FAILED");
  switch (data.result) {
    case "pending":
      return { status: 200, body: { success: true, data: { status: "pending" } } };
    case "completed": {
      const pickedUpAt = toInstant(data.picked_up_at);
      if (!pickedUpAt) return failure("REQUEST_FAILED");
      return {
        status: 200,
        body: { success: true, data: { status: "completed", picked_up_at: pickedUpAt } },
      };
    }
    case "status_unavailable":
      return failure("STATUS_UNAVAILABLE");
    case "not_found":
      return failure("NOT_FOUND");
    default:
      return failure("REQUEST_FAILED");
  }
}

/**
 * Common request pipeline: CORS, method, session, staff role, exact body, shared
 * limiter, then the business operation. Every response is JSON with no-store.
 */
export function createPickupHandler(
  deps: PickupDependencies,
  withConfirm: boolean,
  run: (input: PickupInput, actor: string) => Promise<PickupResult>,
) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("Origin");
    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Expose-Headers": "Retry-After",
      ...(origin && deps.allowedOrigins.includes(origin)
        ? { "Access-Control-Allow-Origin": origin }
        : {}),
    };
    const send = (result: PickupResult, extra: Record<string, string> = {}) =>
      Response.json(result.body, { status: result.status, headers: { ...headers, ...extra } });

    if (origin && !deps.allowedOrigins.includes(origin)) return send(failure("FORBIDDEN"));
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST")
      return send(failure("METHOD_NOT_ALLOWED"), { Allow: "POST, OPTIONS" });
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return send(failure("SIGN_IN_REQUIRED"));
    try {
      const auth = await deps.verifyUser(token);
      if (auth.error?.status === 0 || (auth.error?.status ?? 0) >= 500)
        return send(failure("SERVICE_UNAVAILABLE"));
      if (auth.error || !auth.data.user) return send(failure("SIGN_IN_REQUIRED"));
      const actor = auth.data.user.id;
      const staff = await deps.findStaff(actor);
      if (staff.error) return send(failure("SERVICE_UNAVAILABLE"));
      if (staff.data?.role !== "volunteer" && staff.data?.role !== "coordinator")
        return send(failure("FORBIDDEN"));

      if (
        req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
      )
        return send(failure("INVALID_INPUT"));
      const body = await readDistributionBody(req);
      if (!body.valid) return send(failure("INVALID_INPUT"));
      const input = parsePickupInput(body.body, withConfirm);
      if (!input) return send(failure("INVALID_INPUT"));

      const operation: PickupOperation = !withConfirm
        ? "status"
        : input.confirm
          ? "confirm"
          : "check";
      const limit = await deps.rateLimit(actor, operation);
      if (limit.error || !isRecord(limit.data) || typeof limit.data.allowed !== "boolean")
        return send(failure("SERVICE_UNAVAILABLE"));
      if (!limit.data.allowed) {
        const retry = Number(limit.data.retry_after);
        return send(failure("RATE_LIMITED"), {
          "Retry-After": String(
            Number.isSafeInteger(retry) && retry > 0 ? Math.min(retry, 60) : 60,
          ),
        });
      }
      return send(await run(input, actor));
    } catch {
      return send(failure("SERVICE_UNAVAILABLE"));
    }
  };
}
