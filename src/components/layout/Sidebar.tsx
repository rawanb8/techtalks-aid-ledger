"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { SITE } from "../../config/site";
import { cn } from "../../lib/cn";
import { getNavItemsForRole, getQuickActionsForRole, isActivePath } from "../../lib/navigation";
import { ROLE_LABELS, type UserRole } from "../../types/auth";
import { Icon, type IconName } from "../icons";

import { Brand } from "./Brand";

interface SidebarProps {
  role: UserRole;
  /** Icon-only mode on desktop. */
  collapsed?: boolean;
  /** Called after a link is clicked (closes the mobile drawer). */
  onNavigate?: () => void;
  /** Optional counts next to items, e.g. { duplicates: 5 }. Pass only real numbers. */
  counts?: Partial<Record<string, number>>;
}

/**
 * Left navigation, structured like the team prototype: Operations, Quick actions,
 * organization card. Quick actions are shortcuts, so they are never marked active.
 */
export function Sidebar({ role, collapsed = false, onNavigate, counts }: SidebarProps) {
  const pathname = usePathname() ?? "";
  const items = getNavItemsForRole(role);
  const actions = getQuickActionsForRole(role);

  return (
    <div className="flex h-full flex-col border-r border-line bg-surface">
      <div className={cn("flex h-16 items-center", collapsed ? "justify-center px-3" : "px-5")}>
        <Brand collapsed={collapsed} onNavigate={onNavigate} />
      </div>

      <nav
        aria-label="Main navigation"
        className={cn("flex-1 overflow-y-auto pb-6 pt-4", collapsed ? "px-3" : "px-4")}
      >
        <NavGroup label="Operations" collapsed={collapsed}>
          {items.map((item) => (
            <NavLink
              key={item.id}
              href={item.href}
              icon={item.icon}
              label={item.label}
              active={isActivePath(pathname, item.href)}
              count={counts?.[item.id]}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ))}
        </NavGroup>

        <NavGroup label="Quick actions" collapsed={collapsed} className="mt-8">
          {actions.map((action) => (
            <NavLink
              key={action.id}
              href={action.href}
              icon={action.icon}
              label={action.label}
              active={false}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ))}
        </NavGroup>
      </nav>

      <div className={cn("p-3", collapsed && "hidden")}>
        <div className="flex items-start justify-between gap-2 rounded-2xl border border-line bg-surface-raised px-4 py-3">
          <div className="min-w-0 leading-snug">
            <p className="truncate text-sm font-semibold text-ink">{SITE.organization}</p>
            <p className="truncate text-xs text-ink-muted">NGO {ROLE_LABELS[role]}</p>
          </div>
          <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />
        </div>
      </div>
    </div>
  );
}

function NavGroup({
  label,
  collapsed,
  className,
  children,
}: {
  label: string;
  collapsed: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <p
        className={cn(
          "px-3 pb-2 text-[11px] font-semibold tracking-[0.14em] text-ink-subtle uppercase",
          collapsed && "sr-only",
        )}
      >
        {label}
      </p>
      <ul className="space-y-1">{children}</ul>
    </div>
  );
}

interface NavLinkProps {
  href: string;
  icon: IconName;
  label: string;
  active: boolean;
  collapsed: boolean;
  count?: number;
  onNavigate?: () => void;
}

function NavLink({ href, icon, label, active, collapsed, count, onNavigate }: NavLinkProps) {
  return (
    <li>
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        title={collapsed ? label : undefined}
        className={cn(
          "relative flex items-center gap-3 rounded-xl py-2.5 text-sm font-medium transition-colors",
          collapsed ? "justify-center px-0" : "px-3",
          active
            ? "bg-primary-soft text-primary-strong"
            : "text-ink-muted hover:bg-surface-muted hover:text-ink",
        )}
      >
        <Icon name={icon} size="md" className={active ? "text-primary" : undefined} />
        <span className={cn("flex-1", collapsed && "sr-only")}>{label}</span>
        {count !== undefined && count > 0 && (
          <span
            className={cn(
              "flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-on-accent",
              collapsed && "absolute right-1 top-1 h-4 min-w-4 px-1 text-[10px]",
            )}
          >
            {count}
          </span>
        )}
      </Link>
    </li>
  );
}
