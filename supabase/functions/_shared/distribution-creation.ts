import type { RoundStats } from "./round-stats.ts";

/** API-05. Shared by the Edge handler and browser; contains no credentials. */
export interface CreateDistributionRequest {
  name: string;
  distribution_date: string;
  beneficiary_ids?: string[];
}
export interface CreateReceipt {
  round: { id: string; name: string; distribution_date: string; status: "planned" };
  added_count: number;
  already_assigned_count: number;
  rejected_count: 0;
  assignments: Array<{ id: string; round_id: string; beneficiary_id: string; assigned_at: string }>;
  stats: RoundStats;
  replayed: boolean;
}
export const creationErrorCodes = [
  "INVALID_INPUT",
  "SIGN_IN_REQUIRED",
  "FORBIDDEN",
  "METHOD_NOT_ALLOWED",
  "HOUSEHOLDS_NOT_ELIGIBLE",
  "IDEMPOTENCY_KEY_REUSED",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "INTERNAL",
  "SERVICE_UNAVAILABLE",
] as const;
export type CreationErrorCode = (typeof creationErrorCodes)[number];
export interface CreationError {
  code: CreationErrorCode;
  message: string;
  details?: {
    rejected: Array<{
      beneficiary_id: string;
      reason: "not_found" | "household_inactive" | "household_duplicate";
    }>;
  };
}
export type CreateDistributionResponse =
  { success: true; data: CreateReceipt } | { success: false; error: CreationError };
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function normalizeRoundName(value: string) {
  return value.replace(/\s+/g, " ").trim();
}
export function validRoundName(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    Array.from(value).length > 1000 ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value)
  )
    return false;
  const normalized = normalizeRoundName(value);
  return (
    Array.from(normalized.replace(/ /g, "")).length >= 2 && Array.from(normalized).length <= 150
  );
}
export function parseCreationInput(value: unknown): Required<CreateDistributionRequest> | null {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !["name", "distribution_date", "beneficiary_ids"].includes(key),
    ) ||
    !validRoundName(value.name) ||
    !isCalendarDate(value.distribution_date)
  )
    return null;
  const ids = Object.hasOwn(value, "beneficiary_ids") ? value.beneficiary_ids : [];
  if (!Array.isArray(ids) || ids.length > 1000 || !ids.every(isUuid)) return null;
  return {
    name: normalizeRoundName(value.name),
    distribution_date: value.distribution_date,
    beneficiary_ids: [...new Set(ids.map((id) => id.toLowerCase()))].sort(),
  };
}
/** Copy only approved fields out of untrusted transport data. */
export function parseCreateReceipt(value: unknown): CreateReceipt | null {
  if (
    !isRecord(value) ||
    !isRecord(value.round) ||
    !isRecord(value.stats) ||
    !Array.isArray(value.assignments) ||
    value.assignments.length > 1000
  )
    return null;
  const r = value.round,
    s = value.stats;
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (
    !isUuid(r.id) ||
    !validRoundName(r.name) ||
    !isCalendarDate(r.distribution_date) ||
    r.status !== "planned" ||
    typeof value.replayed !== "boolean" ||
    !count(value.added_count) ||
    !count(value.already_assigned_count) ||
    value.rejected_count !== 0 ||
    !count(s.assigned) ||
    !count(s.completed) ||
    !count(s.pending) ||
    s.assigned < s.completed + s.pending ||
    value.added_count !== value.assignments.length
  )
    return null;
  const assignments: CreateReceipt["assignments"] = [];
  const ids = new Set<string>();
  for (const a of value.assignments) {
    if (
      !isRecord(a) ||
      !isUuid(a.id) ||
      a.round_id !== r.id ||
      !isUuid(a.beneficiary_id) ||
      ids.has(a.beneficiary_id) ||
      typeof a.assigned_at !== "string" ||
      !Number.isFinite(Date.parse(a.assigned_at))
    )
      return null;
    ids.add(a.beneficiary_id);
    assignments.push({
      id: a.id,
      round_id: r.id,
      beneficiary_id: a.beneficiary_id,
      assigned_at: a.assigned_at,
    });
  }
  return {
    round: { id: r.id, name: r.name, distribution_date: r.distribution_date, status: "planned" },
    added_count: value.added_count,
    already_assigned_count: value.already_assigned_count,
    rejected_count: 0,
    assignments,
    stats: { assigned: s.assigned, completed: s.completed, pending: s.pending },
    replayed: value.replayed,
  };
}
