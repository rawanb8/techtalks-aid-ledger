import type { FormHTMLAttributes, ReactNode } from "react";

import { cn } from "../../../lib/cn";

interface FormCardProps extends FormHTMLAttributes<HTMLFormElement> {
  title?: string;
  description?: string;
  children: ReactNode;
}

/** Card that wraps a <form>. Accepts any form props (onSubmit, noValidate...). */
export function FormCard({ title, description, children, className, ...formProps }: FormCardProps) {
  return (
    <form
      {...formProps}
      className={cn(
        "w-full max-w-2xl rounded-3xl border border-line bg-surface-raised p-6 shadow-card sm:p-8",
        className,
      )}
    >
      {(title || description) && (
        <div className="mb-7">
          {title && <h2 className="text-xl font-bold tracking-tight text-ink">{title}</h2>}
          {description && (
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{description}</p>
          )}
        </div>
      )}
      <div className="space-y-6">{children}</div>
    </form>
  );
}

/** Row for submit and cancel buttons at the bottom of a FormCard. */
export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3 border-t border-line pt-6", className)}>
      {children}
    </div>
  );
}
