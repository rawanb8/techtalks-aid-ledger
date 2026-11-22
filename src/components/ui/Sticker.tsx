import type { ReactNode } from "react";

import { Icon, type IconName } from "../icons";
import { cn } from "../../lib/cn";

interface StickerProps {
  icon: IconName;
  title: string;
  children?: ReactNode;
  /** Slight tilt, like a sticker placed by hand. */
  tilt?: "left" | "right" | "none";
  className?: string;
}

const TILTS = { left: "-rotate-3", right: "rotate-2", none: "" } as const;

/** Cut-out style note with a thick light outline and sparkles, laid over photos. */
export function Sticker({ icon, title, children, tilt = "left", className }: StickerProps) {
  return (
    <div
      className={cn(
        "relative w-60 rounded-[1.25rem] border-[5px] border-surface-raised bg-accent p-4 text-on-accent shadow-float",
        TILTS[tilt],
        className,
      )}
    >
      <Icon name="sparkles" size="md" className="absolute -right-3 -top-4 text-surface-raised" />
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-on-accent text-accent">
          <Icon name={icon} size="sm" />
        </span>
        <div>
          <p className="text-sm font-bold leading-snug">{title}</p>
          {children && <p className="mt-1 text-xs leading-snug">{children}</p>}
        </div>
      </div>
    </div>
  );
}
