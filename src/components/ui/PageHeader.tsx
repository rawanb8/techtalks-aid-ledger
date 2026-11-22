import type { ReactNode } from "react";

import { cn } from "../../lib/cn";

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Small uppercase label above the title, e.g. "Household registry". */
  kicker?: string;
  /** One quiet line under the description, e.g. "R3 · Planned for Sprint 4". */
  meta?: ReactNode;
  /** Buttons on the right, e.g. "Register beneficiary". */
  actions?: ReactNode;
  className?: string;
}

/** Page title block as in the team prototype: uppercase label, serif title, short description. One per page. */
export function PageHeader({
  title,
  description,
  kicker,
  meta,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="max-w-2xl">
        {kicker && (
          <p className="mb-2 text-xs font-semibold tracking-[0.16em] text-ink-muted uppercase">
            {kicker}
          </p>
        )}
        <h1 className="font-display text-4xl font-semibold tracking-tight text-ink sm:text-[2.75rem]">
          {title}
        </h1>
        {description && (
          <p className="mt-2 text-base leading-relaxed text-ink-muted">{description}</p>
        )}
        {meta && <p className="mt-3 text-sm font-semibold text-accent-strong">{meta}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-3">{actions}</div>}
    </header>
  );
}
