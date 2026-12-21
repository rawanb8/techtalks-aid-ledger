/**
 * AID-226 / AID-254: deliberate, coordinator-only retrieval of ONE existing
 * household's QR card (for reprinting). Ordinary table reads no longer expose
 * QR tokens (migration 20261221000100).
 *
 * POST /functions/v1/household-qr   { "beneficiary_id": "<uuid>" }
 * 200 { success: true, data: { beneficiary_id, family_name, area, status, qr_token } }
 * Errors { success: false, error: { code, message } } with the status in householdQrErrors.
 *
 * Every success is recorded (household, coordinator, time) by the SQL function,
 * and each coordinator may retrieve at most 30 cards per minute. Nothing is logged
 * except fixed failure codes (never tokens, names or ids).
 */
import { isRecord, isUuid } from "../_shared/distribution-creation.ts";
import { readBoundedJsonBody } from "../_shared/distribution-http.ts";
import { retryAfterSeconds, type MutationRateLimit } from "../_shared/mutation-rate-limit.ts";
import { originPolicy } from "../_shared/origin-policy.ts";
import { logSafeFailure } from "../_shared/safe-log.ts";

export const HOUSEHOLD_QR_BODY_LIMIT = 1024;

export const householdQrErrors = {
  INVALID_INPUT: [400, "Select a valid household."],
  SIGN_IN_REQUIRED: [401, "Sign in again to continue."],
  FORBIDDEN: [403, "Only coordinators can view existing QR cards."],
  NOT_FOUND: [404, "Household not found."],
  METHOD_NOT_ALLOWED: [405, "QR card service unavailable."],
  PAYLOAD_TOO_LARGE: [413, "Request too large."],
  RATE_LIMITED: [429, "Too many QR cards requested. Wait a minute and try again."],
  REQUEST_FAILED: [500, "Unable to load the QR card."],
  SERVICE_UNAVAILABLE: [503, "QR card service unavailable."],
} as const;
export type HouseholdQrErrorCode = keyof typeof householdQrErrors;

export interface HouseholdQrCard {
  beneficiary_id: string;
  family_name: string;
  area: string;
  status: "active" | "inactive" | "duplicate";
  qr_token: string;
}

export interface HouseholdQrDependencies {
  allowedOrigins: string[];
  verifyUser(token: string): PromiseLike<{
    data: { user: { id: string } | null };
    error: { status?: number } | null;
  }>;
  findStaff(userId: string): PromiseLike<{ data: { role: string } | null; error: unknown }>;
  rateLimit: MutationRateLimit;
  retrieve(args: {
    p_beneficiary_id: string;
    p_actor: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
  log?: (line: string) => void;
}

const STATUSES = ["active", "inactive", "duplicate"];

function parseCard(data: unknown, beneficiaryId: string): HouseholdQrCard | null {
  if (!isRecord(data)) return null;
  const keys = ["beneficiary_id", "family_name", "area", "status", "qr_token"];
  if (Object.keys(data).length !== keys.length || !keys.every((key) => Object.hasOwn(data, key)))
    return null;
  const { beneficiary_id, family_name, area, status, qr_token } = data;
  if (
    !isUuid(beneficiary_id) ||
    beneficiary_id.toLowerCase() !== beneficiaryId ||
    typeof family_name !== "string" ||
    !family_name.trim() ||
    typeof area !== "string" ||
    !area.trim() ||
    typeof status !== "string" ||
    !STATUSES.includes(status) ||
    !isUuid(qr_token)
  )
    return null;
  return {
    beneficiary_id: beneficiaryId,
    family_name,
    area,
    status: status as HouseholdQrCard["status"],
    qr_token: qr_token.toLowerCase(),
  };
}

export function createHouseholdQrHandler(deps: HouseholdQrDependencies) {
  const log = deps.log ?? console.error;

  return async (req: Request): Promise<Response> => {
    const cors = originPolicy(req, deps.allowedOrigins, "POST, OPTIONS");
    const send = (body: unknown, status: number, extra: Record<string, string> = {}) =>
      Response.json(body, {
        status,
        headers: { ...cors.headers, ...extra, "Cache-Control": "no-store" },
      });
    const fail = (code: HouseholdQrErrorCode, extra: Record<string, string> = {}) =>
      send(
        { success: false, error: { code, message: householdQrErrors[code][1] } },
        householdQrErrors[code][0],
        extra,
      );

    if (!cors.allowed) return fail("FORBIDDEN");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors.headers });
    if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", { Allow: "POST, OPTIONS" });

    try {
      const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
      if (!token) return fail("SIGN_IN_REQUIRED");
      const auth = await deps.verifyUser(token);
      if (auth.error)
        return auth.error.status === 401 || auth.error.status === 403
          ? fail("SIGN_IN_REQUIRED")
          : fail("SERVICE_UNAVAILABLE");
      const actor = auth.data.user?.id;
      if (!actor) return fail("SIGN_IN_REQUIRED");

      const staff = await deps.findStaff(actor);
      if (staff.error) return fail("SERVICE_UNAVAILABLE");
      if (staff.data?.role !== "coordinator") return fail("FORBIDDEN");

      let limit: { allowed: boolean; retryAfter: number };
      try {
        limit = await deps.rateLimit(actor);
      } catch {
        logSafeFailure("household_qr", "rate_limit_unavailable", undefined, log);
        return fail("SERVICE_UNAVAILABLE");
      }
      if (!limit.allowed)
        return fail("RATE_LIMITED", { "Retry-After": retryAfterSeconds(limit.retryAfter) });

      if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("Content-Type") ?? ""))
        return fail("INVALID_INPUT");
      const read = await readBoundedJsonBody(req, HOUSEHOLD_QR_BODY_LIMIT);
      if (!read.valid) return fail(read.status === 413 ? "PAYLOAD_TOO_LARGE" : "INVALID_INPUT");
      const body = read.body;
      if (
        !isRecord(body) ||
        Object.keys(body).length !== 1 ||
        !Object.hasOwn(body, "beneficiary_id") ||
        !isUuid(body.beneficiary_id)
      )
        return fail("INVALID_INPUT");
      const beneficiaryId = (body.beneficiary_id as string).toLowerCase();

      const { data, error } = await deps.retrieve({
        p_beneficiary_id: beneficiaryId,
        p_actor: actor,
      });
      if (error) {
        const code = isRecord(error) ? error.code : undefined;
        if (code === "AL403") return fail("FORBIDDEN");
        if (code === "AL404") return fail("NOT_FOUND");
        if (code === "AL400") return fail("INVALID_INPUT");
        logSafeFailure("household_qr", "rpc_failed", error, log);
        return fail("REQUEST_FAILED");
      }
      const card = parseCard(data, beneficiaryId);
      if (!card) {
        logSafeFailure("household_qr", "unexpected_result", undefined, log);
        return fail("REQUEST_FAILED");
      }
      return send({ success: true, data: card }, 200);
    } catch {
      logSafeFailure("household_qr", "unexpected_exception", undefined, log);
      return fail("SERVICE_UNAVAILABLE");
    }
  };
}
