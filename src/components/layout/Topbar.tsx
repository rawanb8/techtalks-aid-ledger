"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode, RefObject } from "react";

import { ROUTES } from "../../config/routes";
import { getBreadcrumbs } from "../../lib/navigation";
import type { SessionUser, UserRole } from "../../types/auth";
import { Icon } from "../icons";

import { UserMenu } from "./UserMenu";

interface TopbarProps {
  role: UserRole;
  user?: SessionUser;
  sessionActions?: ReactNode;
  /** Sidebar toggle: collapses on desktop, opens the drawer on mobile. */
  onToggleSidebar: () => void;
  sidebarExpanded: boolean;
  toggleRef?: RefObject<HTMLButtonElement | null>;
}

/** Top bar as in the prototype: sidebar toggle, breadcrumb, search, notifications, user menu. */
export function Topbar({
  role,
  user,
  sessionActions,
  onToggleSidebar,
  sidebarExpanded,
  toggleRef,
}: TopbarProps) {
  const pathname = usePathname() ?? "";
  const crumbs = getBreadcrumbs(pathname);

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur-md sm:px-6">
      <button
        ref={toggleRef}
        type="button"
        onClick={onToggleSidebar}
        aria-label="Toggle navigation"
        aria-expanded={sidebarExpanded}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink"
      >
        <Icon name="sidebar" size="md" />
      </button>

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center gap-2 text-sm text-ink-muted">
          <li className="flex items-center">
            <Link
              href={ROUTES.dashboard}
              aria-label="Dashboard home"
              className="rounded-md p-1 hover:text-ink"
            >
              <Icon name="home" size="sm" />
            </Link>
          </li>
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <li key={crumb.label} className="flex min-w-0 items-center gap-2">
                <Icon name="chevronRight" size="xs" className="shrink-0 text-ink-subtle" />
                {crumb.href && !last ? (
                  <Link href={crumb.href} className="truncate hover:text-ink">
                    {crumb.label}
                  </Link>
                ) : (
                  <span aria-current="page" className="truncate font-semibold text-ink">
                    {crumb.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <Link
        href={ROUTES.beneficiaries}
        className="hidden h-10 w-72 items-center gap-2 rounded-xl border border-line bg-surface-raised px-3 text-sm text-ink-muted hover:border-primary/40 hover:text-ink md:flex"
      >
        <Icon name="search" size="sm" />
        <span>Search households</span>
      </Link>

      <UserMenu role={role} user={user} actions={sessionActions} />
    </header>
  );
}
