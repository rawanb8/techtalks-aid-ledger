"use client";

import { type FormEvent, useRef, useState } from "react";

import { Button } from "../../../components/ui/Button";
import { PageHeader } from "../../../components/ui/PageHeader";
import { FormActions, FormCard } from "../../../components/ui/form/FormCard";
import { FormField, fieldDescribedBy } from "../../../components/ui/form/FormField";
import { Input } from "../../../components/ui/form/Input";
import {
  type DistributionErrors,
  type DistributionFields,
  validateDistribution,
} from "../distribution-validation";

interface DistributionFormProps {
  onCreate: (fields: DistributionFields) => void;
  onCancel: () => void;
}

export function DistributionForm({ onCreate, onCancel }: DistributionFormProps) {
  const [fields, setFields] = useState<DistributionFields>({ name: "", distribution_date: "" });
  const [errors, setErrors] = useState<DistributionErrors>({});
  const submitted = useRef(false);

  function updateField(field: keyof DistributionFields, value: string) {
    const nextFields = { ...fields, [field]: value };
    setFields(nextFields);
    if (errors[field]) {
      const result = validateDistribution(nextFields);
      setErrors((previous) => ({
        ...previous,
        [field]: result.valid ? undefined : result.errors[field],
      }));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitted.current) return;

    const result = validateDistribution(fields);
    if (!result.valid) {
      setErrors(result.errors);
      const firstInvalidField = result.errors.name ? "name" : "distribution_date";
      event.currentTarget.querySelector<HTMLInputElement>(`[name="${firstInvalidField}"]`)?.focus();
      return;
    }

    submitted.current = true;
    onCreate(result.payload);
  }

  return (
    <>
      <PageHeader
        kicker="Distribution rounds"
        title="Create distribution round"
        description="Enter a name and date to preview a new planned round."
      />
      <FormCard aria-label="Create distribution round" onSubmit={handleSubmit} noValidate>
        <FormField
          id="round-name"
          label="Round name"
          required
          hint="Use 2 to 150 characters. Names may be reused."
          error={errors.name}
        >
          <Input
            id="round-name"
            name="name"
            required
            value={fields.name}
            onChange={(event) => updateField("name", event.target.value)}
            invalid={Boolean(errors.name)}
            aria-describedby={fieldDescribedBy("round-name", {
              hint: "Use 2 to 150 characters. Names may be reused.",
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
        <FormActions>
          <Button type="submit">Create distribution round</Button>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </FormActions>
      </FormCard>
    </>
  );
}
