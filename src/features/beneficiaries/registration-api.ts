import { FunctionsFetchError } from "@supabase/supabase-js";

import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import type {
  BeneficiaryRegistrationData,
  BeneficiaryRegistrationRequest,
  BeneficiaryRegistrationResponse,
} from "../../types/beneficiary-registration";

const errors: Partial<Record<number, string>> = {
  400: "The registration information was rejected. Go back to review the household details.",
  401: "Your session has expired. Sign in again before submitting this registration.",
  403: "Your account does not have permission to register households.",
  500: "The server could not confirm registration. Check beneficiaries before starting another registration.",
};
const networkError =
  "Connection interrupted. Registration may have been saved. Check beneficiaries before starting another registration.";
const unexpectedError =
  "The registration response could not be verified. Check beneficiaries before starting another registration.";

/** Client-side certainty about a submission; not an API response field or database column. */
export type RegistrationSubmissionResult =
  | Extract<BeneficiaryRegistrationResponse, { success: true }>
  | (Extract<BeneficiaryRegistrationResponse, { success: false }> & {
      outcome: "rejected" | "unknown";
    });

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function isRegistrationData(value: unknown): value is BeneficiaryRegistrationData {
  return (
    isRecord(value) &&
    isUuid(value.id) &&
    typeof value.family_name === "string" &&
    Boolean(value.family_name.trim()) &&
    value.status === "active" &&
    isUuid(value.qr_token) &&
    Array.isArray(value.possible_duplicates) &&
    value.possible_duplicates.every(
      (match: unknown) =>
        isRecord(match) && isUuid(match.beneficiary_id) && match.review_status === "pending",
    )
  );
}

export async function registerBeneficiary(
  payload: BeneficiaryRegistrationRequest,
): Promise<RegistrationSubmissionResult> {
  try {
    const supabase = getSupabaseBrowserClient();
    // The existing authenticated client supplies the current session token to the function.
    const { data, error, response } = await supabase.functions.invoke<unknown>(
      "register-beneficiary",
      {
        method: "POST",
        body: payload,
      },
    );

    if (
      !error &&
      response?.status === 201 &&
      isRecord(data) &&
      data.success === true &&
      isRegistrationData(data.data)
    ) {
      return { success: true, data: data.data };
    }
    const message = response && errors[response.status];
    return {
      success: false,
      error: message ?? (error instanceof FunctionsFetchError ? networkError : unexpectedError),
      outcome: response && [400, 401, 403].includes(response.status) ? "rejected" : "unknown",
    };
  } catch {
    return { success: false, error: unexpectedError, outcome: "unknown" };
  }
}
