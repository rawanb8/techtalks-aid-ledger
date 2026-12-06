import type { BeneficiaryStatus } from "../../types/beneficiary";
import type { BeneficiaryRegistrationRequest } from "../../types/beneficiary-registration";

export const DISTRIBUTION_STATUSES = ["planned", "active", "completed", "cancelled"] as const;

export type DistributionStatus = (typeof DISTRIBUTION_STATUSES)[number];

export interface DistributionRound {
  id: string;
  name: string;
  distribution_date: string;
  status: DistributionStatus;
}

/** Synthetic view-model counts, not columns in distribution_rounds. */
export interface DistributionRoundPreview extends DistributionRound {
  assigned: number;
  completed: number;
  /** Current backend pending total when supplied; omitted only by legacy synthetic previews. */
  pending?: number;
  /** Optional identities behind base counts; injected legacy aggregate rounds may omit them. */
  assignedBeneficiaryIds?: readonly string[];
}

/** Fictitious candidates for the local assignment preview only. */
export interface DemoBeneficiary extends Pick<
  BeneficiaryRegistrationRequest,
  "family_name" | "area"
> {
  id: string;
  status: BeneficiaryStatus;
  pendingDuplicateReview?: boolean;
  created_at?: string;
}
