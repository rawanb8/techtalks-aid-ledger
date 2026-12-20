import { FunctionsFetchError } from "@supabase/supabase-js";

import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import type {
  BeneficiaryRegistrationData,
  BeneficiaryRegistrationRequest,
  BeneficiaryRegistrationResponse,
} from "../../types/beneficiary-registration";

const errors: Partial<Record<number, string>> = {
  400: "The request was rejected. Check the original registration status before changing its details.",
  401: "Your session has expired. Sign in again before submitting this registration.",
  403: "Your account does not have permission to register households.",
  404: "No committed receipt is visible yet. The original request may still be running. Check again or retry the unchanged registration with its original key.",
  409: "This registration key belongs to different details. Check the original registration status before continuing.",
  500: "The server could not confirm registration. Use Check registration status before submitting again.",
};
const networkError =
  "Connection interrupted. Registration may have been saved. Use Check registration status when connected.";
const unexpectedError =
  "The registration response could not be verified. Use Check registration status before continuing.";

/** Client-side certainty about a submission; not an API response field or database column. */
export type RegistrationSubmissionResult =
  | Extract<BeneficiaryRegistrationResponse, { success: true }>
  | (Extract<BeneficiaryRegistrationResponse, { success: false }> & {
      outcome: "rejected" | "unknown" | "not-sent" | "cancelled";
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
  context?: RegistrationContext,
): Promise<RegistrationSubmissionResult> {
  return requestRegistration("POST", context, payload);
}

export type RegistrationContext = { actorId: string; requestKey: string };

export async function recoverRegistration(context: RegistrationContext) {
  return requestRegistration("GET", context);
}

export async function cancelRegistration(context: RegistrationContext) {
  return requestRegistration("DELETE", context);
}

async function requestRegistration(
  method: "GET" | "POST" | "DELETE",
  context?: RegistrationContext,
  payload?: BeneficiaryRegistrationRequest,
): Promise<RegistrationSubmissionResult> {
  try {
    const supabase = getSupabaseBrowserClient();
    let headers: Record<string, string> | undefined;
    if (context) {
      const { data, error } = await supabase.auth.getSession();
      if (
        error ||
        !data.session ||
        data.session.user.id !== context.actorId ||
        !isUuid(context.requestKey)
      ) {
        return {
          success: false,
          outcome: "not-sent",
          error: "Sign in as the original staff member to recover this registration.",
        };
      }
      headers = {
        "Idempotency-Key": context.requestKey,
        Authorization: "Bearer " + data.session.access_token,
      };
    }
    // The existing authenticated client supplies the current session token to the function.
    const { data, error, response } = await supabase.functions.invoke<unknown>(
      "register-beneficiary",
      {
        method,
        ...(method === "POST" ? { body: payload } : {}),
        ...(headers ? { headers } : {}),
        signal: AbortSignal.timeout(15000),
      },
    );

    if (
      !error &&
      response?.status === 200 &&
      method !== "POST" &&
      context &&
      isRecord(data) &&
      data.success === true &&
      Object.keys(data).length === 2 &&
      isRecord(data.data) &&
      Object.keys(data.data).length === 2 &&
      data.data.status === "cancelled" &&
      data.data.request_key === context.requestKey.toLowerCase()
    ) {
      return {
        success: false,
        outcome: "cancelled",
        error: "Interrupted registration cancelled. You can start a new registration.",
      };
    }
    if (
      !error &&
      (response?.status === 200 || (method === "POST" && response?.status === 201)) &&
      isRecord(data) &&
      data.success === true &&
      isRegistrationData(data.data)
    ) {
      return { success: true, data: data.data };
    }
    // The SDK leaves HTTP-error JSON in its response instead of returning it as data.
    const failure: unknown =
      error && response
        ? await response
            .clone()
            .json()
            .catch(() => null)
        : data;
    const validError =
      isRecord(failure) && failure.success === false && typeof failure.error === "string";
    const message = validError && response ? errors[response.status] : undefined;
    return {
      success: false,
      error:
        message ??
        (method === "DELETE"
          ? "Cancellation could not be verified. Check registration status or retry cancellation when connected before starting another registration."
          : error instanceof FunctionsFetchError
            ? networkError
            : unexpectedError),
      outcome:
        validError && response && [400, 401, 403].includes(response.status)
          ? "rejected"
          : "unknown",
    };
  } catch {
    return { success: false, error: unexpectedError, outcome: "unknown" };
  }
}
