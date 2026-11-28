import {
  countFamilyNameCharacters,
  FAMILY_NAME_LIMIT,
  FAMILY_NAME_MIN,
} from "../../../supabase/functions/_shared/beneficiary-registration";
import type { BeneficiaryRegistrationRequest } from "../../types/beneficiary-registration";

export { countFamilyNameCharacters, FAMILY_NAME_LIMIT };
export const AREA_LIMIT = 100;

export type RegistrationFields = Required<BeneficiaryRegistrationRequest>;
export type RegistrationErrors = Partial<Record<keyof RegistrationFields, string>>;

type ValidationResult =
  | { valid: true; payload: BeneficiaryRegistrationRequest }
  | { valid: false; errors: RegistrationErrors };

export function countAreaCharacters(value: string) {
  return Array.from(value.trim()).length;
}

function normalizeLebanesePhone(value: string) {
  // Provisional demo rule. Confirm accepted prefixes and formatting against API-01.
  const compact = value.replace(/[\s-]/g, "");

  if (/^\+961[1-9][0-9]{6,7}$/.test(compact)) {
    return compact;
  }

  if (/^(?:0[1-9][0-9]{6}|[1-9][0-9]{7})$/.test(compact)) {
    return `+961${compact.replace(/^0/, "")}`;
  }

  return undefined;
}

export function validateRegistration(fields: RegistrationFields): ValidationResult {
  const errors: RegistrationErrors = {};
  const familyName = fields.family_name.trim();
  const area = fields.area.trim();
  const phone = fields.phone.trim();
  const familyNameLength = countFamilyNameCharacters(familyName);

  if (familyNameLength === 0) {
    errors.family_name = "Enter the family name.";
  } else if (familyNameLength < FAMILY_NAME_MIN || familyNameLength > FAMILY_NAME_LIMIT) {
    errors.family_name = "Enter 2–150 characters, excluding spaces.";
  }

  if (!area) {
    errors.area = "Enter an area.";
  } else if (countAreaCharacters(area) > AREA_LIMIT) {
    errors.area = "Use 100 characters or fewer.";
  }

  const normalizedPhone = phone ? normalizeLebanesePhone(phone) : undefined;

  if (phone && !normalizedPhone) {
    errors.phone = "Enter a Lebanese phone number, for example 03 123 456 or +961 3 123 456.";
  }

  if (Object.keys(errors).length) {
    return { valid: false, errors };
  }

  const payload: BeneficiaryRegistrationRequest = { family_name: familyName, area };

  if (normalizedPhone) {
    payload.phone = normalizedPhone;
  }

  return { valid: true, payload };
}
