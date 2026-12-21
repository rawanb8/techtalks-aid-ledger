// AID-226 / AID-222: client for deliberate, coordinator-only retrieval of one
// existing household's QR card. Contract: docs/AID-226-229-qr-access-and-origins.md.
// Never read beneficiaries.qr_token directly: ordinary staff reads no longer
// include it (migration 20261221000100).
import { isRecord, isUuid } from "../../../supabase/functions/_shared/distribution-creation";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { getSupabasePublicConfig } from "../../lib/supabase/config";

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
  beneficiaryId: string;
  familyName: string;
  area: string;
  status: "active" | "inactive" | "duplicate";
  qrToken: string;
}

export type HouseholdQrOutcome =
  | { kind: "card"; card: HouseholdQrCard }
  | { kind: "rejected"; code: HouseholdQrErrorCode; retryAfter?: number }
  | { kind: "unknown" };

const unknown = { kind: "unknown" } as const;
const statuses = ["active", "inactive", "duplicate"];

function hasKeys(value: Record<string, unknown>, ...keys: string[]) {
  return (
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
  );
}

/** Strict parser: anything unexpected is "unknown", never a card. */
export function parseHouseholdQrResponse(
  beneficiaryId: string,
  status: number,
  body: unknown,
  retryAfter: string | null = null,
): HouseholdQrOutcome {
  if (!isRecord(body)) return unknown;
  if (status === 200 && body.success === true && hasKeys(body, "success", "data")) {
    const data = body.data;
    if (
      !isRecord(data) ||
      !hasKeys(data, "beneficiary_id", "family_name", "area", "status", "qr_token") ||
      !isUuid(data.beneficiary_id) ||
      data.beneficiary_id.toLowerCase() !== beneficiaryId.toLowerCase() ||
      typeof data.family_name !== "string" ||
      !data.family_name.trim() ||
      typeof data.area !== "string" ||
      !data.area.trim() ||
      typeof data.status !== "string" ||
      !statuses.includes(data.status) ||
      !isUuid(data.qr_token)
    )
      return unknown;
    return {
      kind: "card",
      card: {
        beneficiaryId: data.beneficiary_id.toLowerCase(),
        familyName: data.family_name,
        area: data.area,
        status: data.status as HouseholdQrCard["status"],
        qrToken: data.qr_token.toLowerCase(),
      },
    };
  }
  if (body.success !== false || !hasKeys(body, "success", "error")) return unknown;
  const error = body.error;
  if (!isRecord(error) || !hasKeys(error, "code", "message")) return unknown;
  const code = error.code;
  if (typeof code !== "string" || !Object.hasOwn(householdQrErrors, code)) return unknown;
  const known = code as HouseholdQrErrorCode;
  if (householdQrErrors[known][0] !== status || typeof error.message !== "string") return unknown;
  if (known === "RATE_LIMITED") {
    const seconds = Number(retryAfter);
    return Number.isInteger(seconds) && seconds >= 1 && seconds <= 60
      ? { kind: "rejected", code: known, retryAfter: seconds }
      : { kind: "rejected", code: known };
  }
  return { kind: "rejected", code: known };
}

/** Coordinator action: fetch one household's QR card. Each success is audited server-side. */
export async function retrieveHouseholdQr(
  userId: string,
  beneficiaryId: string,
): Promise<HouseholdQrOutcome> {
  if (!isUuid(beneficiaryId)) return { kind: "rejected", code: "INVALID_INPUT" };
  try {
    const { data, error } = await getSupabaseBrowserClient().auth.getSession();
    const session = data.session;
    if (error || !session || session.user.id !== userId)
      return { kind: "rejected", code: "SIGN_IN_REQUIRED" };
    const { url, publicKey } = getSupabasePublicConfig();
    const response = await fetch(new URL("/functions/v1/household-qr", url), {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + session.access_token,
        apikey: publicKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ beneficiary_id: beneficiaryId.toLowerCase() }),
    });
    return parseHouseholdQrResponse(
      beneficiaryId,
      response.status,
      await response.json(),
      response.headers.get("Retry-After"),
    );
  } catch {
    return unknown;
  }
}
