import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../src/components/layout/AppShell";
import { ModuleCards } from "../../src/features/dashboard/components/ModuleCards";

vi.mock("next/navigation", () => ({
  usePathname: () => "/beneficiaries/register",
}));

function setDesktop(desktop: boolean) {
  window.matchMedia = vi
    .fn()
    .mockImplementation(() => ({ matches: desktop })) as unknown as typeof window.matchMedia;
}

beforeEach(() => setDesktop(true));
afterEach(() => cleanup());

function renderShell(role: "coordinator" | "volunteer" = "coordinator") {
  return render(
    <AppShell
      role={role}
      user={{ name: "Layla Haddad", email: "layla@example.org" }}
      sessionActions={<button type="button">Log out</button>}
      navCounts={{ duplicates: 5 }}
    >
      <ModuleCards />
    </AppShell>,
  );
}

function mainNav() {
  return screen.getAllByRole("navigation", { name: /main navigation/i })[0];
}

describe("Sidebar (prototype structure)", () => {
  it("shows Operations and Quick actions for coordinators", () => {
    renderShell("coordinator");
    const nav = mainNav();
    expect(within(nav).getByText("Operations")).toBeTruthy();
    expect(within(nav).getByText("Quick actions")).toBeTruthy();
    expect(within(nav).getAllByRole("link")).toHaveLength(8);
    expect(within(nav).getByRole("link", { name: /duplicate reviews/i }).textContent).toContain(
      "5",
    );
  });

  it("limits volunteers to their pages", () => {
    renderShell("volunteer");
    const nav = mainNav();
    expect(within(nav).queryByRole("link", { name: /reports/i })).toBeNull();
    expect(within(nav).queryByRole("link", { name: /distributions/i })).toBeNull();
    expect(within(nav).getByRole("link", { name: /qr verification/i })).toBeTruthy();
  });

  it("keeps Beneficiaries active on the register page", () => {
    renderShell();
    const nav = mainNav();
    expect(
      within(nav)
        .getByRole("link", { name: /^beneficiaries$/i })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(nav)
        .getByRole("link", { name: /register household/i })
        .getAttribute("aria-current"),
    ).toBeNull();
  });

  it("collapses to icons on desktop", () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: /toggle navigation/i }));
    expect(
      within(mainNav())
        .getByRole("link", { name: /^dashboard$/i })
        .getAttribute("title"),
    ).toBe("Dashboard");
  });
});

describe("Top bar", () => {
  it("shows the breadcrumb and the user menu", () => {
    renderShell();
    const crumbs = screen.getByRole("navigation", { name: /breadcrumb/i });
    expect(crumbs.textContent).toContain("Beneficiaries");
    expect(crumbs.textContent).toContain("Register household");

    fireEvent.click(screen.getByRole("button", { name: /layla haddad/i }));
    expect(screen.getByText("layla@example.org")).toBeTruthy();
    expect(screen.getByRole("button", { name: /log out/i })).toBeTruthy();
  });
});

describe("Mobile drawer", () => {
  it("opens, moves focus in, and closes with Escape", () => {
    setDesktop(false);
    renderShell();
    const toggle = screen.getByRole("button", { name: /toggle navigation/i });
    fireEvent.click(toggle);
    expect(screen.getByRole("dialog", { name: /navigation menu/i })).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /close navigation menu/i }),
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});

describe("Dashboard modules", () => {
  it("show only the role's modules", () => {
    renderShell("volunteer");
    const main = screen.getByRole("main");
    expect(within(main).getByText("QR Verification")).toBeTruthy();
    expect(within(main).queryByText("Reports")).toBeNull();
  });
});
