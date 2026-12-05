import type { UUID } from "../../../docs/reference/distribution-contract.types";
import { assignRoundBeneficiaries } from "./distribution-write-api";
import type {
  AssignmentErrorCode,
  AssignmentOutcome,
  SubmitAssignments,
} from "./assignment-submission";

const errorCodes: ReadonlySet<string> = new Set([
  "INVALID_INPUT",
  "SIGN_IN_REQUIRED",
  "FORBIDDEN",
  "ROUND_NOT_FOUND",
  "METHOD_NOT_ALLOWED",
  "ROUND_NOT_ASSIGNABLE",
  "HOUSEHOLDS_NOT_ELIGIBLE",
  "PICKUP_HISTORY_PROTECTED",
  "IDEMPOTENCY_KEY_REUSED",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "INTERNAL",
  "SERVICE_UNAVAILABLE",
]);

export function createAssignmentSubmitter(roundId: UUID): SubmitAssignments {
  return async (ids): Promise<AssignmentOutcome> => {
    const result = await assignRoundBeneficiaries(roundId, ids as readonly UUID[]);
    if (result.outcome === "unknown") return { status: "unknown" };
    if (result.outcome === "rejected") {
      const code = result.error.code;
      if (!errorCodes.has(code)) return { status: "unknown" };
      return {
        status: "rejected",
        code: code as AssignmentErrorCode,
        ...(code === "HOUSEHOLDS_NOT_ELIGIBLE" &&
        "details" in result.error &&
        result.error.details?.rejected
          ? {
              rejectedHouseholds: result.error.details.rejected.map((row) => ({
                beneficiaryId: row.beneficiary_id,
                reason: row.reason,
              })),
            }
          : {}),
      };
    }

    // The write client validates that every distinct submitted
    // household is either newly assigned or already assigned.
    return {
      status: "confirmed",
      acceptedIds: [...new Set(ids)],
    };
  };
}
