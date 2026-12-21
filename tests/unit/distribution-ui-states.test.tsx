import { navigation } from "../helpers/distribution-test-app";
import { Component, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSearchParams } from "next/navigation";
import DistributionsLoading from "../../app/(dashboard)/distributions/loading";
import DashboardLoading from "../../app/(dashboard)/loading";
import DistributionError from "../../app/(dashboard)/distributions/error";
import { AppShell } from "../../src/components/layout/AppShell";
import {
  DistributionSessionProvider,
  useDistributionSession,
} from "../../src/features/distributions/distribution-session";
import { DistributionCreation } from "../helpers/DemoDistributionCreation";
import { MOCK_BENEFICIARIES } from "../../src/features/distributions/mock-beneficiaries";

const pool = MOCK_BENEFICIARIES.slice(0, 5);
beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

class TestBoundary extends Component<
  { children: ReactNode; recover: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <DistributionError
        error={new Error("private technical diagnostic")}
        retry={() => {
          this.props.recover();
          this.setState({ failed: false });
        }}
      />
    ) : (
      this.props.children
    );
  }
}
function PlanningPage({ broken }: { broken: boolean }) {
  const step = useSearchParams().get("step");
  if (broken) throw new Error("private technical diagnostic");
  return (
    <DistributionCreation step={step === "households" || step === "review" ? step : "details"} />
  );
}
function SessionProbe() {
  const { rounds, dispatch } = useDistributionSession();
  return (
    <>
      <button
        onClick={() =>
          dispatch({ type: "assign", roundId: "demo-round-2", ids: [pool[0].id], candidates: pool })
        }
      >
        Assign a household
      </button>
      <output aria-label="Confirmed assignments">
        {rounds.find((round) => round.id === "demo-round-2")!.assigned}
      </output>
    </>
  );
}

describe("distribution loading and error recovery", () => {
  it.each([DashboardLoading, DistributionsLoading])(
    "keeps shared loading announcements inside the shell without replacing navigation (%#)",
    (Loading) => {
      navigation.reset();
      render(
        <AppShell role="coordinator" user={{ name: "Test coordinator" }}>
          <Loading />
        </AppShell>,
      );
      expect(within(screen.getByRole("main")).getByRole("status")).toHaveTextContent("Loading...");
      expect(screen.getByRole("status")).toHaveAttribute("aria-atomic", "true");
      expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
      expect(screen.getByRole("link", { name: "Distributions" })).toHaveAttribute(
        "href",
        "/distributions",
      );
    },
  );
  it("announces a safe error, supports retry and leaves a list recovery link", () => {
    navigation.reset("/distributions/new");
    const retry = vi.fn();
    render(
      <DistributionSessionProvider>
        <DistributionError error={{ message: "private technical diagnostic" }} retry={retry} />
      </DistributionSessionProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Try again");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.queryByText(/private technical diagnostic/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to distributions" })).toHaveAttribute(
      "href",
      "/distributions",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it("preserves draft fields, selected IDs and confirmed round data when a failed page is retried", () => {
    navigation.reset("/distributions/new");
    vi.spyOn(console, "error").mockImplementation(() => {}); // Expected test-only boundary failure.
    let broken = false;
    const tree = () => (
      <DistributionSessionProvider beneficiaries={pool}>
        <SessionProbe />
        <TestBoundary
          recover={() => {
            broken = false;
            view.rerender(tree());
          }}
        >
          <PlanningPage broken={broken} />
        </TestBoundary>
      </DistributionSessionProvider>
    );
    const view = render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Assign a household" }));
    fireEvent.change(screen.getByLabelText(/^Round name/), {
      target: { value: "Recoverable plan" },
    });
    fireEvent.change(screen.getByLabelText(/^Distribution date/), {
      target: { value: "2026-12-10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue to households" }));
    fireEvent.click(screen.getByLabelText("Meadow household"));
    broken = true;
    view.rerender(tree());
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirmed assignments")).toHaveTextContent("41");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByLabelText("Meadow household")).toBeChecked();
    act(() => navigation.push("/distributions/new"));
    expect(screen.getByLabelText(/^Round name/)).toHaveValue("Recoverable plan");
    expect(screen.getByLabelText(/^Distribution date/)).toHaveValue("2026-12-10");
    expect(screen.getByLabelText("Confirmed assignments")).toHaveTextContent("41");
  });
});
