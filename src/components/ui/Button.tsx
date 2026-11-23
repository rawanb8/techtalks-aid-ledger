import type { ButtonHTMLAttributes, ReactNode } from "react";

import { Icon } from "../icons";
import { cn } from "../../lib/cn";

export type ButtonVariant = "primary" | "accent" | "secondary" | "inverse" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55";

const VARIANTS: Record<ButtonVariant, string> = {
  /** Default action (teal). */
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  /** The single most important action on a screen (coral). */
  accent: "bg-accent text-on-accent hover:bg-accent-hover",
  /** Outlined, for secondary actions on light backgrounds. */
  secondary: "border border-line-strong bg-surface-raised text-ink hover:border-primary/40",
  /** Light pill for use on teal (inverse) backgrounds. */
  inverse: "bg-on-inverse text-inverse hover:bg-on-inverse/85",
  ghost: "text-ink-muted hover:bg-surface-muted hover:text-ink",
};

/** Colors of the round arrow badge at the end of a pill. */
const ARROW_TONES: Record<ButtonVariant, string> = {
  primary: "bg-on-primary text-primary",
  accent: "bg-on-accent text-accent",
  secondary: "bg-primary text-on-primary",
  inverse: "bg-inverse text-on-inverse",
  ghost: "bg-surface-muted text-ink",
};

const SIZES: Record<ButtonSize, { plain: string; arrow: string; circle: string }> = {
  sm: { plain: "h-9 px-4 text-sm", arrow: "h-9 pl-4 pr-1 text-sm", circle: "h-7 w-7" },
  md: { plain: "h-11 px-5 text-sm", arrow: "h-11 pl-5 pr-1.5 text-sm", circle: "h-8 w-8" },
  lg: { plain: "h-13 px-7 text-base", arrow: "h-13 pl-7 pr-1.5 text-base", circle: "h-10 w-10" },
};

interface StyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leaves room for the round arrow badge (see <ButtonContent>). */
  arrow?: boolean;
  className?: string;
}

/** Button classes, shared by <Button> and <ActionLink>. */
export function buttonStyles({
  variant = "primary",
  size = "md",
  arrow,
  className,
}: StyleOptions = {}): string {
  return cn(BASE, VARIANTS[variant], arrow ? SIZES[size].arrow : SIZES[size].plain, className);
}

/** Label plus optional round arrow badge, shared by <Button> and <ActionLink>. */
export function ButtonContent({
  children,
  variant = "primary",
  size = "md",
  arrow,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  arrow?: boolean;
}) {
  return (
    <>
      {children}
      {arrow && (
        <span
          className={cn(
            "flex items-center justify-center rounded-full",
            SIZES[size].circle,
            ARROW_TONES[variant],
          )}
        >
          <Icon name="chevronsRight" size="sm" />
        </span>
      )}
    </>
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  arrow?: boolean;
}

export function Button({
  variant,
  size,
  arrow,
  className,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button type={type} className={buttonStyles({ variant, size, arrow, className })} {...props}>
      <ButtonContent variant={variant} size={size} arrow={arrow}>
        {children}
      </ButtonContent>
    </button>
  );
}
