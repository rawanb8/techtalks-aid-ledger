import { FunctionsHttpError } from "@supabase/supabase-js";
import type {
  AssignReceipt,
  CreateDistributionHeaders,
  CreateDistributionRequest,
  CreateReceipt,
  DistributionError,
  IneligibleReason,
  ManageRoundAssignmentRequest,
  Rejected,
  UUID,
} from "../../../docs/reference/distribution-contract.types";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { DISTRIBUTION_STATUSES } from "./types";

export type DistributionWriteResult<T> =
  | { outcome: "confirmed"; status: 200 | 201; data: T }
  | { outcome: "rejected"; status: number; error: DistributionError; retryAfter?: string }
  | { outcome: "unknown"; status?: number };

const errorStatuses = {
  INVALID_INPUT: 400,
  SIGN_IN_REQUIRED: 401,
  FORBIDDEN: 403,
  ROUND_NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  ROUND_NOT_ASSIGNABLE: 409,
  HOUSEHOLDS_NOT_ELIGIBLE: 409,
  PICKUP_HISTORY_PROTECTED: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  SERVICE_UNAVAILABLE: 503,
} satisfies Record<DistributionError["code"], number>;

const roundStatuses: ReadonlySet<unknown> = new Set(DISTRIBUTION_STATUSES);
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is UUID {
  return typeof value === "string" && uuidPattern.test(value);
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !datePattern.test(value) || value.startsWith("0000")) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isAssignReceipt(
  value: unknown,
  submittedIds: ReadonlySet<string>,
  roundId?: UUID,
): value is AssignReceipt {
  if (!isRecord(value) || !isRecord(value.round) || !isRecord(value.stats)) return false;
  const { round, stats, assignments } = value;
  if (
    !isUuid(round.id) ||
    (roundId !== undefined && round.id.toLowerCase() !== roundId.toLowerCase()) ||
    typeof round.name !== "string" ||
    !round.name.trim() ||
    !isIsoDate(round.distribution_date) ||
    !roundStatuses.has(round.status) ||
    !isCount(value.added_count) ||
    !isCount(value.already_assigned_count) ||
    value.rejected_count !== 0 ||
    !Array.isArray(assignments) ||
    assignments.length !== value.added_count ||
    value.added_count + value.already_assigned_count !== submittedIds.size ||
    !isCount(stats.assigned) ||
    !isCount(stats.completed) ||
    !isCount(stats.pending) ||
    stats.assigned !== stats.completed + stats.pending ||
    stats.assigned < submittedIds.size
  ) {
    return false;
  }

  const receiptRoundId = round.id.toLowerCase();
  const beneficiaryIds = new Set<string>();
  const assignmentIds = new Set<string>();
  for (const assignment of assignments) {
    if (
      !isRecord(assignment) ||
      !isUuid(assignment.id) ||
      !isUuid(assignment.round_id) ||
      assignment.round_id.toLowerCase() !== receiptRoundId ||
      !isUuid(assignment.beneficiary_id) ||
      !submittedIds.has(assignment.beneficiary_id.toLowerCase()) ||
      typeof assignment.assigned_at !== "string" ||
      !timestampPattern.test(assignment.assigned_at) ||
      !isIsoDate(assignment.assigned_at.slice(0, 10)) ||
      !Number.isFinite(Date.parse(assignment.assigned_at))
    ) {
      return false;
    }
    beneficiaryIds.add(assignment.beneficiary_id.toLowerCase());
    assignmentIds.add(assignment.id.toLowerCase());
  }
  return beneficiaryIds.size === assignments.length && assignmentIds.size === assignments.length;
}

function parseDistributionError(
  value: unknown,
  status: number,
  submittedIds: ReadonlySet<string>,
): DistributionError | undefined {
  if (
    !isRecord(value) ||
    typeof value.code !== "string" ||
    !Object.hasOwn(errorStatuses, value.code) ||
    typeof value.message !== "string" ||
    !value.message.trim()
  ) {
    return undefined;
  }
  const code = value.code as DistributionError["code"];
  const { message, details } = value;
  // Pickup history protection is a removal-only response.
  if (errorStatuses[code] !== status || code === "PICKUP_HISTORY_PROTECTED") return undefined;
  if (code !== "HOUSEHOLDS_NOT_ELIGIBLE") {
    return details === undefined ? { code, message } : undefined;
  }
  if (!isRecord(details) || !Array.isArray(details.rejected)) return undefined;

  const rejectedRows: unknown[] = details.rejected;
  if (rejectedRows.length === 0 || rejectedRows.length > submittedIds.size) return undefined;

  const rejected: Rejected<IneligibleReason>[] = [];
  for (const row of rejectedRows) {
    if (!isRecord(row)) return undefined;
    const { beneficiary_id, reason } = row;
    if (
      !isUuid(beneficiary_id) ||
      !submittedIds.has(beneficiary_id.toLowerCase()) ||
      (reason !== "not_found" &&
        reason !== "household_inactive" &&
        reason !== "household_duplicate")
    ) {
      return undefined;
    }
    rejected.push({ beneficiary_id, reason });
  }
  return { code, message, details: { rejected } };
}

async function invokeWrite<T>(
  endpoint: "create-distribution" | "manage-round-assignment",
  body: CreateDistributionRequest | ManageRoundAssignmentRequest,
  isReceipt: (data: unknown, status: number, submittedIds: ReadonlySet<string>) => data is T,
  headers?: CreateDistributionHeaders & { Authorization?: string },
): Promise<DistributionWriteResult<T>> {
  let status: number | undefined;
  try {
    const submittedIds = new Set((body.beneficiary_ids ?? []).map((id) => id.toLowerCase()));
    const { data, error, response } = await getSupabaseBrowserClient().functions.invoke<unknown>(
      endpoint,
      { method: "POST", body, headers },
    );
    status = response?.status;
    if (
      !error &&
      (status === 200 || status === 201) &&
      isRecord(data) &&
      data.success === true &&
      isReceipt(data.data, status, submittedIds)
    ) {
      return { outcome: "confirmed", status, data: data.data };
    }

    if (error instanceof FunctionsHttpError && response && response.status < 500) {
      const failure: unknown = await response.json();
      const rejection =
        isRecord(failure) && failure.success === false
          ? parseDistributionError(failure.error, response.status, submittedIds)
          : undefined;
      if (rejection) {
        const retryAfter = response.headers.get("Retry-After");
        return {
          outcome: "rejected",
          status: response.status,
          error: rejection,
          ...(response.status === 429 && retryAfter ? { retryAfter } : {}),
        };
      }
    }
  } catch {
    // Transport failures and unparseable responses leave the write outcome unknown.
  }
  return status === undefined ? { outcome: "unknown" } : { outcome: "unknown", status };
}

export function createDistribution(
  { name, distribution_date, beneficiary_ids }: CreateDistributionRequest,
  { idempotencyKey, accessToken }: { idempotencyKey: UUID; accessToken?: string },
): Promise<DistributionWriteResult<CreateReceipt>> {
  return invokeWrite(
    "create-distribution",
    { name, distribution_date, beneficiary_ids },
    (data, status, submittedIds): data is CreateReceipt =>
      isRecord(data) &&
      data.replayed === (status === 200) &&
      isAssignReceipt(data, submittedIds) &&
      data.round.status === "planned" &&
      data.round.distribution_date === distribution_date &&
      data.already_assigned_count === 0,
    {
      "Idempotency-Key": idempotencyKey,
      // Pin the checked session for this request, even if the browser session switches.
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
  );
}

export function assignRoundBeneficiaries(
  roundId: UUID,
  beneficiaryIds: readonly UUID[],
): Promise<DistributionWriteResult<AssignReceipt>> {
  return invokeWrite(
    "manage-round-assignment",
    { action: "assign", round_id: roundId, beneficiary_ids: [...beneficiaryIds] },
    (data, status, submittedIds): data is AssignReceipt =>
      status === 200 &&
      isRecord(data) &&
      !Object.hasOwn(data, "replayed") &&
      isAssignReceipt(data, submittedIds, roundId) &&
      (data.round.status === "planned" || data.round.status === "active"),
  );
}
