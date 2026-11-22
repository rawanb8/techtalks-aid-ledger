import type { ReactNode } from "react";

import { Icon, type IconName } from "../icons";
import { cn } from "../../lib/cn";

export type AlertTone = "info" | "success" | "warning" | "danger";

const TONES: Record<AlertTone, { box: string; icon: IconName }> = {
  info: { box: "bg-info-soft text-info-strong", icon: "info" },
  success: { box: "bg-success-soft text-success-strong", icon: "success" },
  warning: { box: "bg-warning-soft text-warning-strong", icon: "warning" },
  danger: { box: "bg-danger-soft text-danger-strong", icon: "danger" },
};

interface AlertProps {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  className?: string;
}

/**
 * Inline feedback, e.g. TDD 7.1 messages such as "Possible duplicate found."
 * Danger alerts are announced immediately to screen readers.
 */
export function Alert({ tone = "info", title, children, className }: AlertProps) {
  const style = TONES[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-2xl px-4 py-3 text-sm", style.box, className)}
    >
      <Icon name={style.icon} size="md" className="mt-0.5 shrink-0" />
      <div className="space-y-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}
