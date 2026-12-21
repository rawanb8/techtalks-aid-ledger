import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DashboardLayout from "../../app/(dashboard)/layout";
import DashboardPage from "../../app/(dashboard)/dashboard/page";
import BeneficiariesPage from "../../app/(dashboard)/beneficiaries/page";
import RegistrationPage from "../../app/(dashboard)/beneficiaries/register/page";
import DuplicatesPage from "../../app/(dashboard)/duplicates/page";
import DistributionsPage from "../../app/(dashboard)/distributions/page";
import CreateDistributionPage from "../../app/(dashboard)/distributions/new/page";
import DistributionDetailsPage from "../../app/(dashboard)/distributions/[roundId]/page";
import DistributionAssignmentPage from "../../app/(dashboard)/distributions/[roundId]/assign/page";
import VerifyPage from "../../app/(dashboard)/verify/page";
import ReportsPage from "../../app/(dashboard)/reports/page";
import { ROUTES, assignmentHref, distributionHref } from "../../src/config/routes";
import { requireRouteAccess, requireStaff } from "../../src/lib/auth/server";
import { createStaffHandoff, STAFF_HANDOFF_HEADER } from "../../src/lib/auth/request-handoff";

const mocks = vi.hoisted(() => ({
  connection: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  getUser: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  single: vi.fn(),
  createClient: vi.fn(),
  getAll: vi.fn(() => [{ name: "session", value: "test-session" }]),
  loadRoundReport: vi.fn(async () => ({ status: "unavailable" })),
  requestHeaders: vi.fn(() => new Headers()),
}));

vi.mock("../../src/features/reporting/report-source", () => ({
  loadRoundReport: mocks.loadRoundReport,
}));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createClient }));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({
    auth: {
      onAuthStateChange: vi.fn((callback: (event: string, session: unknown) => void) => {
        queueMicrotask(() => callback("INITIAL_SESSION", { user: { id: "staff-id" } }));
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
    },
  }),
}));
vi.mock("../../src/lib/supabase/config", () => ({
  getSupabasePublicConfig: () => ({ url: "https://example.supabase.co", publicKey: "test-key" }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: mocks.getAll }),
  headers: mocks.requestHeaders,
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
vi.mock("next/navigation", () => ({
  usePathname: () => ROUTES.registerHousehold,
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("../../src/features/auth/logout-button", () => ({
  LogoutButton: () => <button>Log out</button>,
}));

function setProfile(role: string) {
  mocks.single.mockResolvedValue({
    data: { id: "staff-id", full_name: "Layla Haddad", role },
    error: null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", undefined);
  mocks.requestHeaders.mockReturnValue(new Headers());
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  mocks.createClient.mockReturnValue({ auth: { getUser: mocks.getUser }, from: mocks.from });
  mocks.getUser.mockResolvedValue({
    data: {
      user: {
        id: "staff-id",
        email: "layla@example.org",
        // Even Auth user metadata cannot override the trusted profile role.
        user_metadata: { role: "coordinator" },
      },
    },
    error: null,
  });
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ single: mocks.single });
  setProfile("volunteer");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("trusted staff sessions", () => {
  it.each(["coordinator", "volunteer"] as const)(
    "reads the current %s profile once for a verified identity",
    async (role) => {
      vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
      setProfile(role);
      const value = createStaffHandoff(
        { userId: "staff-id", user: { email: "verified@example.test" } },
        mocks.getAll(),
      )!;
      mocks.requestHeaders.mockReturnValue(new Headers({ [STAFF_HANDOFF_HEADER]: value }));
      expect(await requireStaff()).toEqual({
        userId: "staff-id",
        role,
        user: { name: "Layla Haddad", email: "verified@example.test" },
      });
      expect(mocks.getUser).not.toHaveBeenCalled();
      expect(mocks.single).toHaveBeenCalledOnce();
      expect(mocks.eq).toHaveBeenCalledWith("id", "staff-id");
    },
  );
  it("does not accept a verified identity without a matching authorized database profile", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    const value = createStaffHandoff({ userId: "staff-id", user: {} }, mocks.getAll())!;
    mocks.requestHeaders.mockReturnValue(new Headers({ [STAFF_HANDOFF_HEADER]: value }));
    mocks.single.mockResolvedValue({
      data: { id: "another-user", role: "coordinator", full_name: "Other" },
      error: null,
    });
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/login");
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.single).toHaveBeenCalledOnce();
  });
  it("reuses a signed proxy verification only for the matching request cookies", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    const staff = {
      userId: "staff-id",
      role: "volunteer" as const,
      user: { name: "Verified volunteer" },
    };
    const value = createStaffHandoff(staff, mocks.getAll())!;
    mocks.requestHeaders.mockReturnValue(new Headers({ [STAFF_HANDOFF_HEADER]: value }));
    expect(await requireStaff()).toEqual(staff);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
    mocks.getAll.mockReturnValueOnce([{ name: "session", value: "different-session" }]);
    expect(await requireStaff()).toMatchObject({
      role: "volunteer",
      user: { name: "Layla Haddad" },
    });
    expect(mocks.getUser).toHaveBeenCalledOnce();
  });
  it("cannot bypass fresh verification with a forged handoff", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    mocks.requestHeaders.mockReturnValue(
      new Headers({ [STAFF_HANDOFF_HEADER]: "forged.coordinator" }),
    );
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/login");
    expect(mocks.getUser).toHaveBeenCalledOnce();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("retains actual page permissions when the verified request belongs to a volunteer", async () => {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43));
    const value = createStaffHandoff(
      { userId: "staff-id", role: "volunteer", user: { name: "Volunteer" } },
      mocks.getAll(),
    )!;
    mocks.requestHeaders.mockReturnValue(new Headers({ [STAFF_HANDOFF_HEADER]: value }));
    await expect(requireRouteAccess(ROUTES.reports)).rejects.toThrow("REDIRECT:/dashboard");
    expect(mocks.getUser).not.toHaveBeenCalled();
  });
  it("waits for a real request before creating the Supabase client", async () => {
    let resumeRequest!: () => void;
    mocks.connection.mockReturnValueOnce(new Promise<void>((resolve) => (resumeRequest = resolve)));

    const session = requireStaff();

    expect(mocks.connection).toHaveBeenCalledOnce();
    expect(mocks.createClient).not.toHaveBeenCalled();

    resumeRequest();
    await expect(session).resolves.toMatchObject({ role: "volunteer" });
    expect(mocks.getUser).toHaveBeenCalledOnce();
  });

  it("verifies the user and returns the Auth ID with their staff profile and email", async () => {
    expect(await requireStaff()).toEqual({
      userId: "staff-id",
      role: "volunteer",
      user: { name: "Layla Haddad", email: "layla@example.org" },
    });
    expect(mocks.getUser).toHaveBeenCalled();
    expect(mocks.from).toHaveBeenCalledWith("users");
    expect(mocks.select).toHaveBeenCalledWith("id, full_name, role");
    expect(mocks.eq).toHaveBeenCalledWith("id", "staff-id");
    const clientOptions = mocks.createClient.mock.calls[0][2];
    expect(clientOptions.cookies.getAll()).toEqual(mocks.getAll());
  });

  it("redirects unauthenticated users without querying profiles", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/login");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("rejects an Auth error even if a user was returned", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "staff-id" } }, error: new Error() });
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/login");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it.each([null, "", "admin", "Coordinator"])("rejects invalid profile role %s", async (role) => {
    mocks.single.mockResolvedValue({
      data: { id: "staff-id", full_name: "Layla", role },
      error: null,
    });
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/login");
  });

  it.each([
    { data: null, error: null },
    { data: null, error: new Error("Profile unavailable") },
    { data: { id: "other-user", full_name: "Other", role: "coordinator" }, error: null },
    { data: { id: "staff-id", full_name: null, role: "coordinator" }, error: null },
  ])("denies missing, unreadable, or malformed profiles", async (result) => {
    mocks.single.mockResolvedValue(result);
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/login");
  });

  it("fails closed on unexpected Supabase failures", async () => {
    mocks.single.mockRejectedValue(new Error("Network unavailable"));
    await expect(requireStaff()).rejects.toThrow("REDIRECT:/login");
  });
});

const sharedPages = [
  [ROUTES.dashboard, DashboardPage],
  [ROUTES.beneficiaries, BeneficiariesPage],
  [ROUTES.registerHousehold, RegistrationPage],
  [ROUTES.verify, VerifyPage],
] as const;
const storedRoundId = "40000000-0000-4000-8000-000000000001";
const openReport = () =>
  ReportsPage({ searchParams: Promise.resolve({ round_id: storedRoundId }) });

describe("report reads", () => {
  it("loads the selected round only for a verified coordinator", async () => {
    setProfile("coordinator");
    expect(await openReport()).toBeTruthy();
    expect(mocks.loadRoundReport).toHaveBeenCalledExactlyOnceWith(storedRoundId);
  });

  it("rejects volunteers before loading the report", async () => {
    await expect(openReport()).rejects.toThrow("REDIRECT:/dashboard");
    expect(mocks.loadRoundReport).not.toHaveBeenCalled();
  });

  it("rejects guests before loading the report", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(openReport()).rejects.toThrow("REDIRECT:/login");
    expect(mocks.loadRoundReport).not.toHaveBeenCalled();
  });

  it("does not read a report for an ambiguous round selection", async () => {
    setProfile("coordinator");
    await ReportsPage({
      searchParams: Promise.resolve({ round_id: [storedRoundId, storedRoundId] }),
    });
    expect(mocks.loadRoundReport).not.toHaveBeenCalled();
  });
});

const coordinatorPages = [
  [ROUTES.duplicates, DuplicatesPage],
  [ROUTES.distributions, DistributionsPage],
  [ROUTES.newDistribution, CreateDistributionPage],
  [
    distributionHref(storedRoundId),
    () => DistributionDetailsPage({ params: Promise.resolve({ roundId: storedRoundId }) }),
  ],
  [
    assignmentHref(storedRoundId),
    () => DistributionAssignmentPage({ params: Promise.resolve({ roundId: storedRoundId }) }),
  ],
  [ROUTES.reports, ReportsPage],
] as const;

describe.each(["coordinator", "volunteer"] as const)("%s page access", (role) => {
  beforeEach(() => setProfile(role));

  it.each(sharedPages)("allows direct access to %s", async (_route, Page) => {
    expect(await Page()).toBeTruthy();
  });

  it.each(coordinatorPages)(
    "guards direct access to %s before returning page content",
    async (_route, Page) => {
      if (role === "coordinator") expect(await Page()).toBeTruthy();
      else await expect(Page()).rejects.toThrow("REDIRECT:/dashboard");
    },
  );

  it("passes the trusted user and role into the shell and registration page", async () => {
    render(await DashboardLayout({ children: await RegistrationPage() }));
    const nav = screen.getByRole("navigation", { name: /main navigation/i });
    expect(within(nav).getByRole("link", { name: /register household/i })).toHaveAttribute(
      "href",
      "/beneficiaries/register",
    );
    for (const label of [/duplicate reviews/i, /distributions/i, /reports/i]) {
      if (role === "coordinator")
        expect(within(nav).getByRole("link", { name: label })).toBeTruthy();
      else expect(within(nav).queryByRole("link", { name: label })).toBeNull();
    }
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("navigation", { name: /main navigation/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Toggle navigation" })).toHaveLength(1);
    expect(screen.getAllByRole("navigation", { name: "Breadcrumb" })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Register household" })).toBeTruthy();
    expect(await screen.findByRole("textbox", { name: "Family name" })).toBeTruthy();
    expect(screen.queryByText(/^Coordinator$/)).toBeNull();
    expect(
      within(screen.getByRole("button", { name: /layla haddad/i })).getByText(
        `NGO ${role === "coordinator" ? "Coordinator" : "Volunteer"}`,
      ),
    ).toBeTruthy();
    if (role === "volunteer") expect(screen.queryByText("NGO Coordinator")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /layla haddad/i }));
    expect(screen.getByText("layla@example.org")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
  });
});

describe("page guards without a valid session", () => {
  beforeEach(() => mocks.single.mockResolvedValue({ data: null, error: null }));

  it.each([...sharedPages, ...coordinatorPages])(
    "denies %s even when Auth has a user",
    async (_route, Page) => {
      await expect(Page()).rejects.toThrow("REDIRECT:/login");
    },
  );

  it("denies the shell instead of defaulting the role to coordinator", async () => {
    await expect(DashboardLayout({ children: "Protected" })).rejects.toThrow("REDIRECT:/login");
  });

  it("redirects unauthenticated page requests to login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(RegistrationPage()).rejects.toThrow("REDIRECT:/login");
  });

  it("never grants access for an unconfigured route", async () => {
    setProfile("coordinator");
    await expect(requireRouteAccess(ROUTES.home)).rejects.toThrow("REDIRECT:/dashboard");
  });
});
