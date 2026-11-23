import { describe, expect, it } from "vitest";

import { NAV_ITEMS, QUICK_ACTIONS } from "../../src/config/navigation";
import { ROUTES } from "../../src/config/routes";
import {
  getActiveNavItem,
  getBreadcrumbs,
  getNavItem,
  getNavItemsForRole,
  getQuickActionsForRole,
  isActivePath,
} from "../../src/lib/navigation";

describe("navigation config", () => {
  it("has unique ids and routes, all from ROUTES", () => {
    const known = Object.values(ROUTES) as string[];
    expect(new Set(NAV_ITEMS.map((item) => item.id)).size).toBe(NAV_ITEMS.length);
    expect(new Set(NAV_ITEMS.map((item) => item.href)).size).toBe(NAV_ITEMS.length);
    for (const item of [...NAV_ITEMS, ...QUICK_ACTIONS]) expect(known).toContain(item.href);
  });

  it("follows the prototype order and labels", () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      "Dashboard",
      "Beneficiaries",
      "Duplicate Reviews",
      "Distributions",
      "QR Verification",
      "Reports",
    ]);
    expect(QUICK_ACTIONS.map((action) => action.label)).toEqual([
      "Register household",
      "Scan QR code",
    ]);
  });

  it("links registration to Aya's page", () => {
    expect(QUICK_ACTIONS[0].href).toBe("/beneficiaries/register");
  });

  it("gives every module a requirement, sprint and capabilities", () => {
    for (const item of NAV_ITEMS.filter((entry) => entry.id !== "dashboard")) {
      expect(item.requirement).toMatch(/^R[1-5]$/);
      expect(item.plannedSprint).toBeGreaterThan(1);
      expect(item.capabilities?.length).toBeGreaterThan(0);
    }
  });
});

describe("role access (TDD 6.2, prototype volunteer view)", () => {
  it("shows coordinators every page", () => {
    expect(getNavItemsForRole("coordinator")).toHaveLength(NAV_ITEMS.length);
  });

  it("limits volunteers to dashboard, beneficiaries and QR verification", () => {
    expect(getNavItemsForRole("volunteer").map((item) => item.id)).toEqual([
      "dashboard",
      "beneficiaries",
      "verify",
    ]);
  });

  it("gives both roles both quick actions", () => {
    expect(getQuickActionsForRole("volunteer")).toHaveLength(2);
    expect(getQuickActionsForRole("coordinator")).toHaveLength(2);
  });
});

describe("path helpers", () => {
  it("matches a page and its sub-pages only", () => {
    expect(isActivePath("/beneficiaries", "/beneficiaries")).toBe(true);
    expect(isActivePath("/beneficiaries/register", "/beneficiaries")).toBe(true);
    expect(isActivePath("/beneficiaries-archive", "/beneficiaries")).toBe(false);
  });

  it("builds breadcrumbs like the prototype", () => {
    expect(getBreadcrumbs("/dashboard")).toEqual([{ label: "Dashboard" }]);
    expect(getBreadcrumbs("/beneficiaries/register")).toEqual([
      { label: "Beneficiaries", href: "/beneficiaries" },
      { label: "Register household" },
    ]);
    expect(getBreadcrumbs("/unknown")).toEqual([]);
  });

  it("finds the active item and rejects unknown ids", () => {
    expect(getActiveNavItem("/verify")?.id).toBe("verify");
    expect(() => getNavItem("nope")).toThrow();
  });
});
