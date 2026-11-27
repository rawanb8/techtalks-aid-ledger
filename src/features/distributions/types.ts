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
}
