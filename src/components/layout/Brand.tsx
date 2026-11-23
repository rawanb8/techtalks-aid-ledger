import Link from "next/link";

import { ROUTES } from "../../config/routes";
import { SITE } from "../../config/site";
import { cn } from "../../lib/cn";
import { Icon } from "../icons";

/** Logo mark (teal tile with a coral dot) and serif wordmark, as in the prototype. */
export function Brand({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={ROUTES.dashboard}
      onClick={onNavigate}
      aria-label={`${SITE.name} home`}
      className="flex shrink-0 items-center gap-2.5 rounded-xl"
    >
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-on-primary">
        <Icon name="brand" size="md" />
        <span
          aria-hidden="true"
          className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent ring-2 ring-primary"
        />
      </span>
      <span
        className={cn(
          "font-display text-2xl font-semibold tracking-tight text-primary",
          collapsed && "sr-only",
        )}
      >
        {SITE.name}
      </span>
    </Link>
  );
}
