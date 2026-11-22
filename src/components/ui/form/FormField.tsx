import type { ReactNode } from "react";

import { Icon } from "../../icons";

/** Element ids FormField uses, so inputs can point aria-describedby at them. */
export function fieldIds(id: string) {
  return { hint: `${id}-hint`, error: `${id}-error` };
}

/** The aria-describedby value for an input inside a FormField. */
export function fieldDescribedBy(id: string, { hint, error }: { hint?: string; error?: string }) {
  if (error) return fieldIds(id).error;
  if (hint) return fieldIds(id).hint;
  return undefined;
}

interface FormFieldProps {
  /** Must match the id of the input inside so the label is connected. */
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}

/**
 * Label, input slot, hint and error message for one form field.
 *
 * <FormField id="family_name" label="Family name" required error={errors.family_name}>
 *   <Input id="family_name" invalid={!!errors.family_name}
 *     aria-describedby={fieldDescribedBy("family_name", { error: errors.family_name })} />
 * </FormField>
 */
export function FormField({ id, label, required, hint, error, children }: FormFieldProps) {
  const ids = fieldIds(id);
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 flex items-baseline gap-1.5 text-sm font-semibold text-ink"
      >
        {label}
        {required ? (
          <span className="text-accent-strong" aria-hidden="true">
            *
          </span>
        ) : (
          <span className="text-xs font-medium text-ink-subtle">Optional</span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p id={ids.hint} className="mt-2 text-xs text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={ids.error}
          role="alert"
          className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-danger-strong"
        >
          <Icon name="alert" size="xs" />
          {error}
        </p>
      )}
    </div>
  );
}
