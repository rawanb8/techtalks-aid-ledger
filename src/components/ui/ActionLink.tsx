import Link, { type LinkProps } from "next/link";
import type { ReactNode } from "react";

import { ButtonContent, buttonStyles, type ButtonSize, type ButtonVariant } from "./Button";

interface ActionLinkProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  arrow?: boolean;
  className?: string;
  children: ReactNode;
}

/** A navigation link that looks like a pill button. */
export function ActionLink({
  variant,
  size,
  arrow,
  className,
  children,
  ...linkProps
}: ActionLinkProps) {
  return (
    <Link {...linkProps} className={buttonStyles({ variant, size, arrow, className })}>
      <ButtonContent variant={variant} size={size} arrow={arrow}>
        {children}
      </ButtonContent>
    </Link>
  );
}
