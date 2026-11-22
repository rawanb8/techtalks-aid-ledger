import type { ReactNode } from "react";

import { cn } from "../../lib/cn";

export type MarkerTone = "accent" | "primary" | "inverse";

/** Highlighter bar color. `inverse` is for text on teal backgrounds. */
const TONES: Record<MarkerTone, string> = {
  accent: "after:bg-accent/45",
  primary: "after:bg-primary-soft",
  inverse: "after:bg-accent",
};

/**
 * Highlighter stroke behind the lower part of a word or number,
 * e.g. <Marker>once</Marker> or <Marker tone="primary">100%</Marker>.
 */
export function Marker({
  children,
  tone = "accent",
  className,
}: {
  children: ReactNode;
  tone?: MarkerTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative inline-block whitespace-nowrap",
        "after:absolute after:inset-x-[-0.12em] after:bottom-[0.08em] after:-z-10 after:h-[0.38em] after:rounded-sm after:content-['']",
        "isolate",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
