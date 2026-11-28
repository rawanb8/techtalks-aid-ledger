export const FAMILY_NAME_MIN = 2;
export const FAMILY_NAME_LIMIT = 150;

export function countFamilyNameCharacters(value: string) {
  return Array.from(value.replace(/\s/g, "")).length;
}

/** API-01 request. Phone, when present, is sent in normalized form. */
export interface BeneficiaryRegistrationRequest {
  family_name: string;
  area: string;
  phone?: string;
}

export interface BeneficiaryRegistrationData {
  id: string;
  family_name: string;
  status: "active";
  qr_token: string;
  possible_duplicates: Array<{ beneficiary_id: string; review_status: "pending" }>;
}

export type BeneficiaryRegistrationResponse =
  { success: true; data: BeneficiaryRegistrationData } | { success: false; error: string };
