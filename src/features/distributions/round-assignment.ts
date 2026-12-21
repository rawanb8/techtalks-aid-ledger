import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { isRecord } from "../../../supabase/functions/_shared/distribution-creation";
import {
  assignmentMessages,
  parseAssignmentInput,
  parseAssignReceipt,
  type AssignmentCode,
} from "../../../supabase/functions/_shared/round-assignment";
import type { AssignmentOutcome } from "./assignment-submission";

const statuses: Record<AssignmentCode, number> = {
  INVALID_INPUT: 400,
  SIGN_IN_REQUIRED: 401,
  FORBIDDEN: 403,
  ROUND_NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  ROUND_NOT_ASSIGNABLE: 409,
  HOUSEHOLDS_NOT_ELIGIBLE: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  SERVICE_UNAVAILABLE: 503,
};
/** One explicit call. Uncertain assignment writes are never automatically replayed. */
export function createRoundAssignmentTransport(getClient = getSupabaseBrowserClient) {
  return async (roundId: string, ids: readonly string[]): Promise<AssignmentOutcome> => {
    const input = parseAssignmentInput({
      action: "assign",
      round_id: roundId,
      beneficiary_ids: ids,
    });
    if (!input) return { status: "rejected", code: "INVALID_INPUT" };
    try {
      const client = getClient();
      const auth = await client.auth.getSession();
      if (auth.error || !auth.data.session?.access_token)
        return { status: "rejected", code: "SIGN_IN_REQUIRED" };
      const result = await client.functions.invoke("manage-round-assignment", { body: input });
      let data: unknown = result.data;
      let status = result.response?.status;
      if (result.error) {
        if (!(result.error.context instanceof Response)) return { status: "unknown" };
        status = result.error.context.status;
        data = await result.error.context.json();
      }
      if (status === 200 && isRecord(data) && data.success === true) {
        const receipt = parseAssignReceipt(data.data, input);
        if (receipt)
          return {
            status: "confirmed",
            acceptedIds: input.beneficiary_ids,
            addedCount: receipt.added_count,
            alreadyAssignedCount: receipt.already_assigned_count,
          };
      }
      if (!isRecord(data) || data.success !== false || !isRecord(data.error))
        return { status: "unknown" };
      const code = data.error.code as AssignmentCode;
      if (
        !Object.hasOwn(assignmentMessages, code) ||
        statuses[code] !== status ||
        code === "INTERNAL" ||
        code === "SERVICE_UNAVAILABLE"
      )
        return { status: "unknown" };
      if (code === "HOUSEHOLDS_NOT_ELIGIBLE") {
        const detail = data.error.details;
        if (
          !isRecord(detail) ||
          !Array.isArray(detail.rejected) ||
          !detail.rejected.length ||
          detail.rejected.length > input.beneficiary_ids.length
        )
          return { status: "unknown" };
        const rejectedHouseholds: NonNullable<
          Extract<AssignmentOutcome, { status: "rejected" }>["rejectedHouseholds"]
        >[number][] = [];
        for (const row of detail.rejected) {
          if (
            !isRecord(row) ||
            typeof row.beneficiary_id !== "string" ||
            !input.beneficiary_ids.includes(row.beneficiary_id) ||
            !["not_found", "household_inactive", "household_duplicate"].includes(String(row.reason))
          )
            return { status: "unknown" };
          rejectedHouseholds.push({
            beneficiaryId: row.beneficiary_id,
            reason: row.reason as "not_found" | "household_inactive" | "household_duplicate",
          });
        }
        return { status: "rejected", code, rejectedHouseholds };
      }
      return { status: "rejected", code };
    } catch {
      return { status: "unknown" };
    }
  };
}
export const submitRoundAssignments = createRoundAssignmentTransport();
