import type { InputHTMLAttributes } from "react";

import { cn } from "../../../lib/cn";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Shows the error style and sets aria-invalid. */
  invalid?: boolean;
}

export function Input({ invalid, className, ...props }: InputProps) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(
        "block h-12 w-full rounded-xl border bg-surface px-4 text-sm text-ink shadow-none transition-colors placeholder:text-ink-subtle",
        "focus:bg-surface-raised focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-0",
        invalid
          ? "border-danger focus-visible:outline-danger"
          : "border-line-strong hover:border-primary/40 focus-visible:outline-primary",
        "disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}
