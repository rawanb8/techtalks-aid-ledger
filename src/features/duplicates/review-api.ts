import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import type {
  DuplicateReviewDetails,
  ReviewDuplicateRequest,
  ReviewDuplicateResponse,
  ReviewDuplicateResult,
} from "../../types/duplicate-review";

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
    if (error || !data) throw new Error("Could not load duplicate reviews.");
    reviews.push(...(data as DuplicateReviewDetails[]));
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
  const statuses = ["active", "inactive", "duplicate"];
  return (
    value.review_id === request.review_id &&
    value.status === request.decision &&
    typeof value.reviewed_at === "string" &&
    typeof value.beneficiary_id === "string" &&
    typeof value.matched_beneficiary_id === "string" &&
    statuses.includes(String(value.beneficiary_status)) &&
    statuses.includes(String(value.previous_beneficiary_status)) &&
    statuses.includes(String(value.matched_status))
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
