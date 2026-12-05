"use client";

import { type FormEvent, useRef, useState } from "react";

import { Button } from "../../../components/ui/Button";
import { Alert } from "../../../components/ui/Alert";
import { FormActions, FormCard } from "../../../components/ui/form/FormCard";
import { FormField, fieldDescribedBy } from "../../../components/ui/form/FormField";
import { Input } from "../../../components/ui/form/Input";
import {
  type DistributionErrors,
  type DistributionFields,
  validateDistribution,
  validateProtectedDistribution,
} from "../distribution-validation";

interface DistributionFormProps {
  onContinue: (fields: DistributionFields) => void;
  onCancel: () => void;
  fields: DistributionFields;
  onChange: (fields: DistributionFields) => void;
  protectedCreation?: boolean;
}

export function DistributionForm({
  onContinue,
  onCancel,
  fields,
  onChange,
  protectedCreation = false,
}: DistributionFormProps) {
  const [errors, setErrors] = useState<DistributionErrors>({});
  const submitted = useRef(false);
<<<<<<< HEAD
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Beirut",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
=======
  const validate = protectedCreation ? validateProtectedDistribution : validateDistribution;
  const nameHint = protectedCreation
    ? "Use at least two non-whitespace characters and at most 150 after normalization."
    : "Use 2 to 150 characters. Names may be reused.";
>>>>>>> origin/main

  function updateField(field: keyof DistributionFields, value: string) {
    const nextFields = { ...fields, [field]: value };
    onChange(nextFields);
    if (errors[field]) {
      const result = validate(nextFields);
      setErrors((previous) => ({
        ...previous,
        [field]: result.valid ? undefined : result.errors[field],
      }));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitted.current) return;

    const result = validate(fields);
    if (!result.valid) {
      setErrors(result.errors);
      const firstInvalidField = result.errors.name ? "name" : "distribution_date";
      event.currentTarget.querySelector<HTMLInputElement>(`[name="${firstInvalidField}"]`)?.focus();
      return;
    }

    submitted.current = true;
    onContinue(result.payload);
  }

  return (
    <>
      <FormCard className="max-w-2xl" aria-label="Round details" onSubmit={handleSubmit} noValidate>
        <FormField id="round-name" label="Round name" required hint={nameHint} error={errors.name}>
          <Input
            id="round-name"
            name="name"
            required
            value={fields.name}
            onChange={(event) => updateField("name", event.target.value)}
            invalid={Boolean(errors.name)}
            aria-describedby={fieldDescribedBy("round-name", {
              hint: nameHint,
              error: errors.name,
            })}
          />
        </FormField>
        <FormField
          id="round-date"
          label="Distribution date"
          required
          error={errors.distribution_date}
        >
          <Input
            id="round-date"
            name="distribution_date"
            type="date"
            required
            min="0001-01-01"
            max="9999-12-31"
            value={fields.distribution_date}
            onChange={(event) => updateField("distribution_date", event.target.value)}
            invalid={Boolean(errors.distribution_date)}
            aria-describedby={fieldDescribedBy("round-date", { error: errors.distribution_date })}
            className="min-w-0"
          />
        </FormField>
        {fields.distribution_date && fields.distribution_date < today && (
          <Alert>This date is in the past. You can still create this round.</Alert>
        )}
        <FormActions>
          <Button type="submit">
            {protectedCreation ? "Review distribution" : "Continue to households"}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </FormActions>
      </FormCard>
    </>
  );
}
