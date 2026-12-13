import { isRecord, isUuid } from "../../../supabase/functions/_shared/distribution-creation";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { getSupabasePublicConfig } from "../../lib/supabase/config";

const prefix = "aidledger:v1:";

export function parsePickupCode(code: string): string | null {
  if (!code.startsWith(prefix)) return null;
  const token = code.slice(prefix.length);
  return isUuid(token) ? token.toLowerCase() : null;
}

export function pickupCardPayload(token: string) {
  return isUuid(token) ? prefix + token.toLowerCase() : null;
}

export const pickupErrors = {
  INVALID_INPUT: [400, "Scan a valid AidLedger code and select an active round."],
  SIGN_IN_REQUIRED: [401, "Sign in again to continue."],
  FORBIDDEN: [403, "Your account cannot verify this pickup."],
  NOT_FOUND: [404, "Code or round unavailable. Check the selected round and scan again."],
  STATUS_UNAVAILABLE: [404, "Pickup status unavailable. Ask a coordinator."],
  METHOD_NOT_ALLOWED: [405, "Pickup service unavailable."],
  ROUND_INACTIVE: [409, "Select an active round."],
  NOT_ASSIGNED: [409, "Household is not assigned to this round."],
  INELIGIBLE: [409, "Household is not eligible for this pickup. Ask a coordinator."],
  ALREADY_COLLECTED: [409, "Aid already collected for this round."],
  RATE_LIMITED: [429, "Too many requests. Try again shortly."],
  REQUEST_FAILED: [500, "Unable to complete the request."],
  SERVICE_UNAVAILABLE: [503, "Pickup service unavailable."],
} as const;

type ErrorCode = keyof typeof pickupErrors;
export type PickupMode = "check" | "confirm" | "status";
export type PickupOutcome =
  | { kind: "eligible"; familyName: string; area: string }
  | { kind: "recorded" | "stored"; pickedUpAt: string }
  | { kind: "pending" | "unknown" }
  | { kind: "rejected"; code: ErrorCode; pickedUpAt?: string; retryAfter?: number };

const unknown = { kind: "unknown" } as const;

function hasKeys(value: Record<string, unknown>, ...keys: string[]) {
  return (
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
  );
}

function isInstant(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

export function parsePickupResponse(
  mode: PickupMode,
  roundId: string,
  status: number,
  body: unknown,
  retryAfter: string | null,
): PickupOutcome {
  if (!isRecord(body)) return unknown;
  if (body.success === true && hasKeys(body, "success", "data") && isRecord(body.data)) {
    const data = body.data;
    if (
      mode === "check" &&
      status === 200 &&
      data.status === "eligible" &&
      hasKeys(data, "status", "round_id", "household") &&
      data.round_id === roundId &&
      isRecord(data.household) &&
      hasKeys(data.household, "family_name", "area") &&
      typeof data.household.family_name === "string" &&
      data.household.family_name.trim() &&
      typeof data.household.area === "string" &&
      data.household.area.trim()
    ) {
      return {
        kind: "eligible",
        familyName: data.household.family_name,
        area: data.household.area,
      };
    }
    if (
      mode === "confirm" &&
      status === 201 &&
      data.status === "completed" &&
      hasKeys(data, "status", "pickup_id", "picked_up_at") &&
      isUuid(data.pickup_id) &&
      isInstant(data.picked_up_at)
    ) {
      return { kind: "recorded", pickedUpAt: data.picked_up_at };
    }
    if (mode === "status" && status === 200) {
      if (data.status === "pending" && hasKeys(data, "status")) return { kind: "pending" };
      if (
        data.status === "completed" &&
        hasKeys(data, "status", "picked_up_at") &&
        isInstant(data.picked_up_at)
      )
        return { kind: "stored", pickedUpAt: data.picked_up_at };
    }
    return unknown;
  }
  if (body.success !== false || !hasKeys(body, "success", "error") || !isRecord(body.error))
    return unknown;
  const error = body.error;
  if (
    typeof error.code !== "string" ||
    !Object.hasOwn(pickupErrors, error.code) ||
    typeof error.message !== "string" ||
    !error.message.trim()
  )
    return unknown;
  const code = error.code as ErrorCode;
  if (pickupErrors[code][0] !== status || (mode === "confirm" && status >= 500)) return unknown;
  if (code === "ALREADY_COLLECTED") {
    if (
      mode === "status" ||
      !hasKeys(error, "code", "message", "details") ||
      !isRecord(error.details) ||
      !hasKeys(error.details, "picked_up_at") ||
      !isInstant(error.details.picked_up_at)
    )
      return unknown;
    return { kind: "rejected", code, pickedUpAt: error.details.picked_up_at };
  }
  if (!hasKeys(error, "code", "message")) return unknown;
  if (code === "RATE_LIMITED") {
    const seconds = retryAfter !== null && /^\d+$/.test(retryAfter) ? Number(retryAfter) : NaN;
    return { kind: "rejected", code, retryAfter: Number.isSafeInteger(seconds) ? seconds : 60 };
  }
  return { kind: "rejected", code };
}

export async function requestPickup(
  userId: string,
  mode: PickupMode,
  roundId: string,
  token: string,
): Promise<PickupOutcome> {
  if (!isUuid(roundId) || !isUuid(token)) return { kind: "rejected", code: "INVALID_INPUT" };
  try {
    const { data, error } = await getSupabaseBrowserClient().auth.getSession();
    const session = data.session;
    if (error || !session || session.user.id !== userId)
      return { kind: "rejected", code: "SIGN_IN_REQUIRED" };
    const { url, publicKey } = getSupabasePublicConfig();
    const endpoint = mode === "status" ? "pickup-status" : "verify-pickup";
    const input = { qr_token: token, round_id: roundId };
    const response = await fetch(new URL("/functions/v1/" + endpoint, url), {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + session.access_token,
        apikey: publicKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(mode === "status" ? input : { ...input, confirm: mode === "confirm" }),
    });
    return parsePickupResponse(
      mode,
      roundId,
      response.status,
      await response.json(),
      response.headers.get("Retry-After"),
    );
  } catch {
    return unknown;
  }
}
