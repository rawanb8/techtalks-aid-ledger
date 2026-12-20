import {
  NAV_ITEMS,
  QUICK_ACTIONS,
  SUB_PAGES,
  type NavItem,
  type QuickAction,
} from "../config/navigation";
import {
  ROUTES,
  assignmentHref,
  distributionHref,
  historicalPickupHref,
  type AppRoute,
} from "../config/routes";
import type { UserRole } from "../types/auth";

export function getNavItemsForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function getQuickActionsForRole(role: UserRole): QuickAction[] {
  return QUICK_ACTIONS.filter((action) => action.roles.includes(role));
}

/** True when `pathname` is the item's page or one of its sub-pages. */
export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function getActiveNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => isActivePath(pathname, item.href));
}

export function getNavItem(id: string): NavItem {
  const item = NAV_ITEMS.find((entry) => entry.id === id);
  if (!item) throw new Error(`Unknown navigation item: ${id}`);
  return item;
}

export interface Crumb {
  label: string;
  href?: string;
}

/** Breadcrumb trail after the home icon, e.g. [Beneficiaries, Register household]. */
export function getBreadcrumbs(pathname: string): Crumb[] {
  const item = getActiveNavItem(pathname);
  if (!item) return [];
  const subLabel = SUB_PAGES[pathname as AppRoute];
  if (subLabel) return [{ label: item.label, href: item.href }, { label: subLabel }];

  // Static creation routes take precedence over the dynamic round segment.
  if (item.href === ROUTES.distributions && !isActivePath(pathname, ROUTES.newDistribution)) {
    const encodedId = pathname.slice(`${item.href}/`.length).split("/")[0];
    if (encodedId) {
      let roundId: string;
      try {
        roundId = decodeURIComponent(encodedId);
      } catch {
        return [{ label: item.label }];
      }
      const detailsHref = distributionHref(roundId);
      const parent = { label: item.label, href: item.href };
      if (pathname === detailsHref) return [parent, { label: "Round details" }];
      if (pathname === historicalPickupHref(roundId)) {
        return [parent, { label: "Round details", href: detailsHref }, { label: "Pickup status" }];
      }
      if (pathname === assignmentHref(roundId)) {
        return [
          parent,
          { label: "Round details", href: detailsHref },
          { label: "Assign beneficiaries" },
        ];
      }
    }
  }
  return [{ label: item.label }];
}
