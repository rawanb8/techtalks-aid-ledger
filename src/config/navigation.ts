/**
 * Sidebar navigation and module details. Structure and labels follow the team
 * prototype; roles follow the TDD 6.2 permission matrix; details come from PRD R1–R5.
 * The sidebar, top bar, dashboard and placeholder pages all read from here.
 */
import type { IconName } from "../components/icons";
import type { UserRole } from "../types/auth";

import { ROUTES, type AppRoute } from "./routes";

const ALL_STAFF: readonly UserRole[] = ["coordinator", "volunteer"];
const COORDINATOR_ONLY: readonly UserRole[] = ["coordinator"];

export interface NavItem {
  id: string;
  label: string;
  href: AppRoute;
  icon: IconName;
  roles: readonly UserRole[];
  /** One line shown under the page title and on dashboard cards. */
  summary: string;
  /** Small uppercase label above the page title. */
  kicker?: string;
  /** PRD requirement (R1–R5). */
  requirement?: string;
  /** Sprint targeted for the module's frontend; backend capabilities may follow later. */
  plannedSprint?: number;
  /** What the module will let staff do (PRD acceptance criteria). */
  capabilities?: readonly string[];
}

/** "Operations" group in the sidebar. */
export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: ROUTES.dashboard,
    icon: "dashboard",
    roles: ALL_STAFF,
    summary: "Your starting point for registration, distribution rounds, and pickups.",
  },
  {
    id: "beneficiaries",
    label: "Beneficiaries",
    href: ROUTES.beneficiaries,
    icon: "households",
    roles: ALL_STAFF,
    kicker: "Household registry",
    summary: "Register, view, search, and update beneficiary households.",
    requirement: "R1",
    plannedSprint: 2,
    capabilities: [
      "Register a household with a family name, area, and optional phone number",
      "Reject incomplete or invalid information with a clear message",
      "Give every registered household a unique record and QR reference",
      "Search and update household records",
    ],
  },
  {
    id: "duplicates",
    label: "Duplicate Reviews",
    href: ROUTES.duplicates,
    icon: "duplicates",
    roles: COORDINATOR_ONLY,
    kicker: "Data quality",
    summary: "Review households flagged as possible duplicates.",
    requirement: "R2",
    plannedSprint: 2,
    capabilities: [
      "Flag possible duplicates, including minor spelling differences",
      "Show why two records were matched, side by side",
      "Confirm or dismiss each possible match, never merging automatically",
      "Keep confirmed duplicates out of new distribution rounds",
    ],
  },
  {
    id: "distributions",
    label: "Distributions",
    href: ROUTES.distributions,
    icon: "rounds",
    roles: COORDINATOR_ONLY,
    kicker: "Distribution rounds",
    summary: "Create distribution rounds, view details, and assign households.",
    requirement: "R3",
    plannedSprint: 2,
    capabilities: [
      "Create a round with a name and date in the session demo",
      "Search and filter rounds, view details, and resume unfinished drafts",
      "Assign eligible households and preview pending pickup totals",
      "Backend persistence and live pickup totals are planned",
      "Aid item management and round status changes are planned",
    ],
  },
  {
    id: "verify",
    label: "QR Verification",
    href: ROUTES.verify,
    icon: "pickup",
    roles: ALL_STAFF,
    kicker: "Pickups",
    summary: "Scan QR codes to verify aid pickups and prevent repeated collection.",
    requirement: "R4",
    plannedSprint: 5,
    capabilities: [
      "Scan a household's QR code during an active round",
      "Confirm the household is assigned to that round",
      "Record each pickup once, even with simultaneous scans",
      "Reject invalid codes and repeated pickups with a clear warning",
    ],
  },
  {
    id: "reports",
    label: "Reports",
    href: ROUTES.reports,
    icon: "reports",
    roles: COORDINATOR_ONLY,
    kicker: "Insights",
    summary: "See assigned, completed, and pending pickups for each round.",
    requirement: "R5",
    plannedSprint: 6,
    capabilities: [
      "Show assigned, completed, and pending totals for each round",
      "Update totals as soon as a pickup is recorded",
      "Show zero completed pickups without errors for new rounds",
    ],
  },
];

export interface QuickAction {
  id: string;
  label: string;
  href: AppRoute;
  icon: IconName;
  roles: readonly UserRole[];
}

/** "Quick actions" group in the sidebar (TDD 6.2: both roles register and verify). */
export const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    id: "register",
    label: "Register household",
    href: ROUTES.registerHousehold,
    icon: "register",
    roles: ALL_STAFF,
  },
  { id: "scan", label: "Scan QR code", href: ROUTES.verify, icon: "scan", roles: ALL_STAFF },
];

/** Pages below a nav item, for the breadcrumb (e.g. Beneficiaries › Register household). */
export const SUB_PAGES: Partial<Record<AppRoute, string>> = {
  [ROUTES.registerHousehold]: "Register household",
  [ROUTES.newDistribution]: "Create round",
};

/** The main action for each role, shown in the dashboard hero. */
export const PRIMARY_ACTIONS: Record<UserRole, { label: string; href: AppRoute }> = {
  coordinator: { label: "Plan a round", href: ROUTES.distributions },
  volunteer: { label: "Scan QR code", href: ROUTES.verify },
};
