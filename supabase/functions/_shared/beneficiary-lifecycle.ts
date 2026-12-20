import { isRecord, isUuid } from "./distribution-creation.ts";

export type LifecycleStatus = "active" | "inactive";
export type LifecycleRequest = { beneficiary_id: string; status: LifecycleStatus };

export const lifecycleErrors = {
  400: "Invalid household status request.",
  401: "Sign in again to update the household.",
  403: "Only coordinators can change household status.",
  404: "Household or status service unavailable.",
  405: "Method not allowed.",
  409: "Household status changed or cannot be updated. Check the refreshed record.",
  429: "Too many status changes. Wait a minute and try again.",
  503: "The status update could not be confirmed. Check the current status before trying again.",
} as const;

export function parseLifecycleRequest(input: unknown): LifecycleRequest | null {
  if (
    !isRecord(input) ||
    Object.keys(input).length !== 2 ||
    !isUuid(input.beneficiary_id) ||
    (input.status !== "active" && input.status !== "inactive")
  )
    return null;
  return { beneficiary_id: input.beneficiary_id.toLowerCase(), status: input.status };
}

export function parseLifecycleReceipt(value: unknown, input: LifecycleRequest) {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 3 ||
    value.beneficiary_id !== input.beneficiary_id ||
    value.status !== input.status ||
    typeof value.changed_at !== "string" ||
    !Number.isFinite(Date.parse(value.changed_at))
  )
    return null;
  return {
    beneficiary_id: input.beneficiary_id,
    status: input.status,
    changed_at: value.changed_at,
  };
}
