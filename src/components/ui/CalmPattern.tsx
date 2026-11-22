import { useId } from "react";

import { cn } from "../../lib/cn";

interface CalmPatternProps {
  className?: string;
  /** "contours" for soft flowing lines, "dots" for a light grid. */
  variant?: "contours" | "dots";
}

/**
 * Quiet decorative background (no meaning, hidden from screen readers).
 * Colors come from the current text color, so set it with a token class:
 * <CalmPattern className="text-decor/15" />
 */
export function CalmPattern({ className, variant = "contours" }: CalmPatternProps) {
  const patternId = `calm-dots-${useId().replace(/:/g, "")}`;

  if (variant === "dots") {
    return (
      <svg
        aria-hidden="true"
        className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
      >
        <defs>
          <pattern id={patternId} width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.4" fill="currentColor" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 300"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
    >
      {Array.from({ length: 9 }, (_, i) => {
        const r = 40 + i * 28;
        return <ellipse key={i} cx="330" cy="250" rx={r * 1.25} ry={r} />;
      })}
      {Array.from({ length: 5 }, (_, i) => {
        const y = 40 + i * 22;
        return (
          <path
            key={`w${i}`}
            d={`M-10 ${y} C 80 ${y - 30}, 160 ${y + 30}, 260 ${y} S 420 ${y - 20}, 420 ${y - 20}`}
          />
        );
      })}
    </svg>
  );
}
