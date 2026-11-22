import Link from "next/link";
import type { ReactNode } from "react";

import { Icon, type IconName } from "../icons";
import { cn } from "../../lib/cn";

export type NotchedCardTone = "light" | "accent" | "inverse";

const TONES: Record<NotchedCardTone, { card: string; icon: string; body: string; pill: string }> = {
  light: {
    card: "bg-surface-raised text-ink border border-line",
    icon: "text-primary",
    body: "text-ink-muted",
    pill: "bg-surface-raised text-ink border border-line",
  },
  accent: {
    card: "bg-accent text-on-accent",
    icon: "text-on-accent",
    body: "text-on-accent",
    pill: "bg-accent text-on-accent",
  },
  inverse: {
    card: "bg-inverse text-on-inverse",
    icon: "text-accent",
    body: "text-on-inverse-muted",
    pill: "bg-inverse text-on-inverse",
  },
};

interface NotchedCardProps {
  href: string;
  icon: IconName;
  title: string;
  description: string;
  /** Small label in the top-right corner, e.g. "R1". */
  tag?: string;
  /** Text of the pill in the cut-out corner. */
  linkLabel: string;
  tone?: NotchedCardTone;
  /** Background class of what the card sits on, so the cut-out matches it. */
  cutoutClassName?: string;
  children?: ReactNode;
}

/** Feature card with a cut-out bottom-left corner holding its link pill. */
export function NotchedCard({
  href,
  icon,
  title,
  description,
  tag,
  linkLabel,
  tone = "light",
  cutoutClassName = "bg-canvas",
  children,
}: NotchedCardProps) {
  const style = TONES[tone];
  return (
    <Link href={href} className="group relative flex h-full flex-col">
      <div
        className={cn(
          "flex flex-1 flex-col rounded-[1.75rem] p-7 pb-16 transition-transform group-hover:-translate-y-1",
          style.card,
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <Icon name={icon} size="xl" className={style.icon} />
          {tag && <span className={cn("text-xs font-semibold", style.body)}>{tag}</span>}
        </div>
        <h3 className="mt-8 text-xl font-bold leading-snug">{title}</h3>
        <p className={cn("mt-3 text-sm leading-relaxed", style.body)}>{description}</p>
        {children}
      </div>

      {/* Cut-out corner: a block in the section color with the pill inside. */}
      <span
        className={cn("absolute bottom-0 left-0 rounded-tr-[1.5rem] pr-2 pt-2", cutoutClassName)}
      >
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold",
            style.pill,
          )}
        >
          {linkLabel}
          <Icon
            name="chevronsRight"
            size="xs"
            className="transition-transform group-hover:translate-x-0.5"
          />
        </span>
      </span>
    </Link>
  );
}
