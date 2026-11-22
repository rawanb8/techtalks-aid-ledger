import type { HTMLAttributes } from "react";

import { cn } from "../../lib/cn";

export type CardTone = "default" | "muted" | "inverse";
export type CardPadding = "none" | "sm" | "md" | "lg";

const TONES: Record<CardTone, string> = {
  default: "border border-line bg-surface-raised shadow-card",
  muted: "border border-line bg-surface",
  inverse: "bg-inverse text-on-inverse",
};

const PADDING: Record<CardPadding, string> = {
  none: "",
  sm: "p-4",
  md: "p-6",
  lg: "p-8",
};

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: CardTone;
  padding?: CardPadding;
}

export function Card({ tone = "default", padding = "md", className, ...props }: CardProps) {
  return <div className={cn("rounded-3xl", TONES[tone], PADDING[padding], className)} {...props} />;
}
