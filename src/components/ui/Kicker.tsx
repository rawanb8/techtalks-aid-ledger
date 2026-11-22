import type { ReactNode } from "react";

import { cn } from "../../lib/cn";

import { Scribble } from "./Scribble";

interface KickerProps {
  children: ReactNode;
  /** "light" on sand/white backgrounds, "dark" on teal backgrounds. */
  on?: "light" | "dark";
  className?: string;
}

/**
 * Handwritten label above a section heading, with a scribble underline.
 * Replaces pill labels: one short phrase, no icon, no border.
 */
export function Kicker({ children, on = "light", className }: KickerProps) {
  return (
    <p
      className={cn(
        "relative inline-block font-hand text-[1.75rem] font-bold leading-none",
        className,
      )}
    >
      <span className={on === "light" ? "text-primary" : "text-on-inverse"}>{children}</span>
      <Scribble className="absolute -bottom-2.5 left-0 h-2.5 w-full text-accent" />
    </p>
  );
}
