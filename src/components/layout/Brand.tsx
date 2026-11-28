import Link from "next/link";

import { ROUTES } from "../../config/routes";
import { SITE } from "../../config/site";
import { cn } from "../../lib/cn";
import { Icon } from "../icons";

/**
 * Logo mark (teal tile with a coral dot) and serif wordmark, as in the prototype.
 * `on="dark"` inverts it for teal surfaces such as the sidebar.
 */
export function Brand({
  collapsed = false,
  onNavigate,
  on = "light",
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  /** Background the logo sits on. */
  on?: "light" | "dark";
}) {
  const dark = on === "dark";
  return (
    <Link
      href={ROUTES.dashboard}
      onClick={onNavigate}
      aria-label={`${SITE.name} home`}
      className="flex shrink-0 items-center gap-2.5 rounded-xl"
    >
      <span
        className={cn(
          "relative flex h-9 w-9 items-center justify-center rounded-xl",
          dark ? "bg-on-inverse text-inverse" : "bg-primary text-on-primary",
        )}
      >
        <Icon name="brand" size="md" />
        <span
          aria-hidden="true"
          className={cn(
            "absolute right-1 top-1 h-2 w-2 rounded-full bg-accent ring-2",
            dark ? "ring-on-inverse" : "ring-primary",
          )}
        />
      </span>
      <span
        className={cn(
          "font-display text-2xl font-semibold tracking-tight",
          dark ? "text-on-inverse" : "text-primary",
          collapsed && "sr-only",
        )}
      >
        {SITE.name}
      </span>
    </Link>
  );
}
