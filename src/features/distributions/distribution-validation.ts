import type { DistributionRound } from "./types";
import {
  isCalendarDate,
  normalizeRoundName,
  validRoundName,
} from "../../../supabase/functions/_shared/distribution-creation";

export type DistributionFields = Pick<DistributionRound, "name" | "distribution_date">;
export type DistributionErrors = Partial<Record<keyof DistributionFields, string>>;

type ValidationResult =
  { valid: true; payload: DistributionFields } | { valid: false; errors: DistributionErrors };

export function validateDistribution(fields: DistributionFields): ValidationResult {
  const errors: DistributionErrors = {};
  const name = normalizeRoundName(fields.name);

  if (!name) {
    errors.name = "Enter a round name.";
  } else if (!validRoundName(fields.name)) {
    errors.name = "Use 2 to 150 characters for the round name.";
  }

  if (!fields.distribution_date) {
    errors.distribution_date = "Enter a distribution date.";
  } else if (!isCalendarDate(fields.distribution_date)) {
    errors.distribution_date = "Enter a valid calendar date in YYYY-MM-DD format.";
  }

  if (Object.keys(errors).length) return { valid: false, errors };

  return { valid: true, payload: { name, distribution_date: fields.distribution_date } };
}

export function validateProtectedDistribution(fields: DistributionFields): ValidationResult {
  const result = validateDistribution(fields);
  const errors = result.valid ? {} : result.errors;
  if (/[\u0000-\u001f\u007f-\u009f]/u.test(fields.name)) {
    errors.name = "Remove control characters from the round name.";
  } else if (Array.from(fields.name).length > 1000) {
    errors.name = "Use at most 1,000 characters before trimming the round name.";
  } else if (result.valid && Array.from(result.payload.name.replace(/\s/g, "")).length < 2) {
    errors.name = "Use at least two non-whitespace characters.";
  }
  return Object.keys(errors).length ? { valid: false, errors } : result;
}
