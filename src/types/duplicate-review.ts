/**
 * Duplicate detection contract (AID-73), shared by the backend and the
 * duplicate-review screen (AID-75). See docs/duplicate-detection.md.
 */
import type { BeneficiaryRegistrationData } from "./beneficiary-registration";
import type { BeneficiaryStatus } from "./beneficiary";
export type { BeneficiaryStatus } from "./beneficiary";

/** Why two households were matched. Labels for the UI are in DUPLICATE_REASON_LABELS. */
export type DuplicateReason = "same_phone" | "same_name" | "similar_name" | "same_area";

export const DUPLICATE_REASON_LABELS: Record<DuplicateReason, string> = {
  same_phone: "Same phone",
  same_name: "Same name",
  similar_name: "Name spelling",
  same_area: "Same area",
};

export type DuplicateReviewStatus = "pending" | "confirmed" | "dismissed";
export type DuplicateDecision = "confirmed" | "dismissed";

/** One row of the `duplicate_review_details` view (coordinators only, via RLS). */
export interface DuplicateReviewDetails {
  review_id: string;
  review_status: DuplicateReviewStatus;
  /** 0 to 1. */
  match_score: number | null;
  match_reasons: DuplicateReason[];
  flagged_at: string;
  reviewed_at: string | null;
  reviewed_by_name: string | null;

  /** The newer registration (marked "duplicate" if the review is confirmed). */
  beneficiary_id: string;
  family_name: string;
  phone: string | null;
  area: string;
  beneficiary_status: BeneficiaryStatus;
  registered_at: string;
  registered_by_name: string | null;

  /** The existing household it was matched with. */
  matched_beneficiary_id: string;
  matched_family_name: string;
  matched_phone: string | null;
  matched_area: string;
  matched_status: BeneficiaryStatus;
  matched_registered_at: string;
}

/** A possible duplicate returned by registration (API-01, `possible_duplicates`). */
export type PossibleDuplicate = BeneficiaryRegistrationData["possible_duplicates"][number];

/** Request body for POST /functions/v1/review-duplicate (API-04). */
export interface ReviewDuplicateRequest {
  review_id: string;
  decision: DuplicateDecision;
}

/** `data` of a successful API-04 response. */
export interface ReviewDuplicateResult {
  review_id: string;
  status: DuplicateDecision;
  reviewed_at: string;
  /** The newer registration. Confirming makes it "duplicate" (from active or inactive). */
  beneficiary_id: string;
  beneficiary_status: BeneficiaryStatus;
  /** Its status before this decision. */
  previous_beneficiary_status: BeneficiaryStatus;
  /** The existing household. Never changed by a decision; may be "inactive". */
  matched_beneficiary_id: string;
  matched_status: BeneficiaryStatus;
}

/** HTTP response body from the protected API-04 Edge Function. */
export type ReviewDuplicateResponse =
  { success: true; data: ReviewDuplicateResult } | { success: false; error: string };
