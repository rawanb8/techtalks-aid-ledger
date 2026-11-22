import type { ReactNode } from "react";

import { Icon, type IconName } from "../icons";
import { cn } from "../../lib/cn";

import { CalmPattern } from "./CalmPattern";

interface EmptyStateProps {
  icon: IconName;
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}

/** Shown when there is nothing to display yet. Never shows invented data. */
export function EmptyState({ icon, title, description, actions, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "relative flex flex-col items-center overflow-hidden rounded-3xl border border-dashed border-line-strong bg-surface px-6 py-12 text-center",
        className,
      )}
    >
      <CalmPattern variant="dots" className="text-decor/10" />
      <span className="relative mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
        <Icon name={icon} size="lg" />
      </span>
      <p className="relative text-lg font-semibold text-ink">{title}</p>
      {description && (
        <p className="relative mt-1.5 max-w-md text-sm leading-relaxed text-ink-muted">
          {description}
        </p>
      )}
      {actions && (
        <div className="relative mt-6 flex flex-wrap justify-center gap-3">{actions}</div>
      )}
    </div>
  );
}
