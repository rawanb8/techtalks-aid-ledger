import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { isBeneficiaryStatus } from "../../types/beneficiary";
import type {
  DuplicateReviewDetails,
  ReviewDuplicateRequest,
  ReviewDuplicateResponse,
  ReviewDuplicateResult,
} from "../../types/duplicate-review";

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const isTimestamp = (value: unknown) =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const isText = (value: unknown) => typeof value === "string" && Boolean(value.trim());
const isNullableText = (value: unknown) => value === null || typeof value === "string";

function isPendingReview(value: unknown): value is DuplicateReviewDetails {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    isUuid(row.review_id) &&
    row.review_status === "pending" &&
    (row.match_score === null ||
      (typeof row.match_score === "number" &&
        Number.isFinite(row.match_score) &&
        row.match_score >= 0 &&
        row.match_score <= 1)) &&
    Array.isArray(row.match_reasons) &&
    row.match_reasons.every((reason) =>
      ["same_phone", "same_name", "similar_name", "same_area"].includes(reason),
    ) &&
    isTimestamp(row.flagged_at) &&
    row.reviewed_at === null &&
    row.reviewed_by_name === null &&
    isUuid(row.beneficiary_id) &&
    isUuid(row.matched_beneficiary_id) &&
    row.beneficiary_id !== row.matched_beneficiary_id &&
    isText(row.family_name) &&
    isText(row.area) &&
    isNullableText(row.phone) &&
    isBeneficiaryStatus(row.beneficiary_status) &&
    isTimestamp(row.registered_at) &&
    isNullableText(row.registered_by_name) &&
    isText(row.matched_family_name) &&
    isText(row.matched_area) &&
    isNullableText(row.matched_phone) &&
    isBeneficiaryStatus(row.matched_status) &&
    isTimestamp(row.matched_registered_at)
  );
}

export async function readPendingReviews(): Promise<DuplicateReviewDetails[]> {
  const client = getSupabaseBrowserClient();
  const reviews: DuplicateReviewDetails[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client
      .from("duplicate_review_details")
      .select("*")
      .eq("review_status", "pending")
      .order("flagged_at", { ascending: false })
      .order("review_id")
      .range(offset, offset + 499);
    if (error || !Array.isArray(data) || !data.every(isPendingReview))
      throw new Error("Could not load duplicate reviews.");
    reviews.push(...data);
    if (data.length < 500) return reviews;
  }
}

export type ReviewSubmission =
  | { success: true; data: ReviewDuplicateResult }
  | { success: false; conflict: boolean; message: string };

function isReviewResult(
  data: unknown,
  request: ReviewDuplicateRequest,
): data is ReviewDuplicateResult {
  if (!data || typeof data !== "object") return false;
  const value = data as Record<string, unknown>;
  return (
    value.review_id === request.review_id &&
    value.status === request.decision &&
    typeof value.reviewed_at === "string" &&
    Number.isFinite(Date.parse(value.reviewed_at)) &&
    isUuid(value.beneficiary_id) &&
    isUuid(value.matched_beneficiary_id) &&
    value.beneficiary_id !== value.matched_beneficiary_id &&
    isBeneficiaryStatus(value.beneficiary_status) &&
    isBeneficiaryStatus(value.previous_beneficiary_status) &&
    isBeneficiaryStatus(value.matched_status) &&
    (request.decision === "confirmed"
      ? value.beneficiary_status === "duplicate" && value.matched_status !== "duplicate"
      : value.beneficiary_status === value.previous_beneficiary_status)
  );
}

/** One request only; ambiguous responses must be reconciled by a fresh read. */
export async function reviewDuplicate(request: ReviewDuplicateRequest): Promise<ReviewSubmission> {
  try {
    const { data, error, response } =
      await getSupabaseBrowserClient().functions.invoke<ReviewDuplicateResponse>(
        "review-duplicate",
        { method: "POST", body: request },
      );
    if (
      !error &&
      response?.status === 200 &&
      data?.success === true &&
      isReviewResult(data.data, request)
    ) {
      return { success: true, data: data.data };
    }
    const status = response?.status;
    return {
      success: false,
      conflict: status === 409,
      message:
        status === 409
          ? "This review changed or the matched household is already a duplicate. Check the refreshed queue before deciding again."
          : status === 401
            ? "Your session has expired. Sign in again."
            : status === 403
              ? "Only coordinators may resolve duplicate reviews."
              : "The decision could not be verified. It may have been saved. Check the refreshed queue before deciding again.",
    };
  } catch {
    return {
      success: false,
      conflict: false,
      message:
        "Connection interrupted. The decision may have been saved. Check the refreshed queue before deciding again.",
    };
  }
}
