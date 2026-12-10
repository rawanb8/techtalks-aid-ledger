import { isCalendarDate, isRecord, isUuid, type CreationError } from "./distribution-creation.ts";
import type { RoundStats } from "./round-stats.ts";

export interface AssignHouseholdsRequest {
  action: "assign";
  round_id: string;
  beneficiary_ids: string[];
}
export interface AssignReceipt {
  round: {
    id: string;
    name: string;
    distribution_date: string;
    status: "planned" | "active" | "completed" | "cancelled";
  };
  added_count: number;
  already_assigned_count: number;
  rejected_count: 0;
  assignments: Array<{ id: string; round_id: string; beneficiary_id: string; assigned_at: string }>;
  stats: RoundStats;
}
export type AssignmentCode =
  | Exclude<CreationError["code"], "IDEMPOTENCY_KEY_REUSED">
  | "ROUND_NOT_FOUND"
  | "ROUND_NOT_ASSIGNABLE";
export interface AssignmentError {
  code: AssignmentCode;
  message: string;
  details?: CreationError["details"];
}
export type AssignmentResponse =
  { success: true; data: AssignReceipt } | { success: false; error: AssignmentError };
export const assignmentStatuses = ["planned", "active", "completed", "cancelled"] as const;
export const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
export function parseRound(value: unknown): AssignReceipt["round"] | null {
  if (
    !isRecord(value) ||
    !isUuid(value.id) ||
    typeof value.name !== "string" ||
    !isCalendarDate(value.distribution_date) ||
    !assignmentStatuses.includes(value.status as (typeof assignmentStatuses)[number])
  )
    return null;
  return {
    id: value.id,
    name: value.name,
    distribution_date: value.distribution_date,
    status: value.status as AssignReceipt["round"]["status"],
  };
}
export function parseStats(value: unknown): AssignReceipt["stats"] | null {
  return isRecord(value) &&
    isCount(value.assigned) &&
    isCount(value.completed) &&
    isCount(value.pending) &&
    value.assigned >= value.completed + value.pending
    ? { assigned: value.assigned, completed: value.completed, pending: value.pending }
    : null;
}
export function parseAssignmentInput(body: unknown): AssignHouseholdsRequest | null {
  if (
    !isRecord(body) ||
    Object.keys(body).length !== 3 ||
    Object.keys(body).some((key) => !["action", "round_id", "beneficiary_ids"].includes(key)) ||
    body.action !== "assign" ||
    !isUuid(body.round_id) ||
    !Array.isArray(body.beneficiary_ids) ||
    body.beneficiary_ids.length < 1 ||
    body.beneficiary_ids.length > 1000 ||
    !body.beneficiary_ids.every(isUuid)
  )
    return null;
  return {
    action: "assign",
    round_id: body.round_id.toLowerCase(),
    beneficiary_ids: [...new Set(body.beneficiary_ids.map((id) => id.toLowerCase()))].sort(),
  };
}
export function parseAssignReceipt(
  value: unknown,
  input: AssignHouseholdsRequest,
): AssignReceipt | null {
  if (!isRecord(value) || "replayed" in value) return null;
  const round = parseRound(value.round),
    stats = parseStats(value.stats);
  if (
    !round ||
    round.id !== input.round_id ||
    !["planned", "active"].includes(round.status) ||
    !stats ||
    !isCount(value.added_count) ||
    !isCount(value.already_assigned_count) ||
    value.rejected_count !== 0 ||
    value.added_count + value.already_assigned_count !== input.beneficiary_ids.length ||
    !Array.isArray(value.assignments) ||
    value.assignments.length !== value.added_count ||
    stats.assigned < input.beneficiary_ids.length
  )
    return null;
  const ids = new Set<string>(),
    rowIds = new Set<string>();
  const assignments: AssignReceipt["assignments"] = [];
  for (const a of value.assignments) {
    if (
      !isRecord(a) ||
      !isUuid(a.id) ||
      rowIds.has(a.id) ||
      a.round_id !== round.id ||
      !isUuid(a.beneficiary_id) ||
      ids.has(a.beneficiary_id) ||
      !input.beneficiary_ids.includes(a.beneficiary_id) ||
      typeof a.assigned_at !== "string" ||
      !Number.isFinite(Date.parse(a.assigned_at))
    )
      return null;
    ids.add(a.beneficiary_id);
    rowIds.add(a.id);
    assignments.push({
      id: a.id,
      round_id: round.id,
      beneficiary_id: a.beneficiary_id,
      assigned_at: a.assigned_at,
    });
  }
  return {
    round,
    stats,
    assignments,
    added_count: value.added_count,
    already_assigned_count: value.already_assigned_count,
    rejected_count: 0,
  };
}
export const assignmentMessages: Record<AssignmentCode, string> = {
  INVALID_INPUT: "Review the round and selected households. Choose 1 to 1,000 households.",
  SIGN_IN_REQUIRED: "Your session has expired. Sign in again.",
  FORBIDDEN: "Only coordinators can assign households.",
  ROUND_NOT_FOUND: "This distribution round no longer exists.",
  ROUND_NOT_ASSIGNABLE: "This round no longer accepts assignments.",
  METHOD_NOT_ALLOWED: "Use POST for this operation.",
  HOUSEHOLDS_NOT_ELIGIBLE: "Some households are no longer eligible. No new assignments were saved.",
  PAYLOAD_TOO_LARGE: "The request exceeds 64 KiB. Reduce your selection.",
  RATE_LIMITED: "Too many requests. Wait before retrying.",
  INTERNAL:
    "The assignment outcome could not be verified. Check stored assignments before submitting again.",
  SERVICE_UNAVAILABLE:
    "The service is unavailable. Check stored assignments before submitting again.",
};
