/** Stored household status; pending duplicate review is a separate review state. */
export type BeneficiaryStatus = "active" | "inactive" | "duplicate";

/** Minimal staff-readable directory projection. No QR token or review-only fields. */
export interface DirectoryBeneficiary {
  id: string;
  family_name: string;
  area: string;
  phone: string | null;
  status: BeneficiaryStatus;
}

export function isBeneficiaryStatus(value: unknown): value is BeneficiaryStatus {
  return value === "active" || value === "inactive" || value === "duplicate";
}
