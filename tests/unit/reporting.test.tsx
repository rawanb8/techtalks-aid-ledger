import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReportsScreen } from "../../src/features/reporting/ReportsScreen";
import { interpretRoundReport } from "../../src/features/reporting/report";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const round = {
  id: "f1880000-0000-4000-8000-000000000001",
  name: "Synthetic reporting round",
  distribution_date: "2026-12-13",
  status: "active",
};

function fixture(assigned: number, completed: number, pending: number) {
  return { success: true, data: { round, stats: { assigned, completed, pending } } };
}

afterEach(() => {
  cleanup();
  refresh.mockReset();
});

describe("coordinator reporting", () => {
  it.each([
    { stats: [10, 6, 4] as const, expected: ["10", "6", "4"] },
    { stats: [10, 0, 10] as const, expected: ["10", "0", "10"] },
    { stats: [10, 6, 3] as const, expected: ["10", "6", "3", "1"] },
  ])(
    "renders the reconciled totals for $stats",
    ({ stats: [assigned, completed, pending], expected }) => {
      render(
        <ReportsScreen
          result={interpretRoundReport(fixture(assigned, completed, pending), round.id)}
        />,
      );
      expect(screen.getAllByRole("definition").map((metric) => metric.textContent)).toEqual(
        expected,
      );
      expect(Boolean(screen.queryByText("Ineligible uncollected households"))).toBe(
        expected.length === 4,
      );
    },
  );

  it("distinguishes a known empty round from a missing one", () => {
    const view = render(
      <ReportsScreen result={interpretRoundReport(fixture(0, 0, 0), round.id)} />,
    );
    expect(screen.getByText("No households assigned yet")).toBeVisible();
    expect(screen.getAllByRole("definition").map((metric) => metric.textContent)).toEqual([
      "0",
      "0",
      "0",
    ]);

    view.rerender(<ReportsScreen result={{ status: "not-found" }} />);
    expect(screen.getByText("Distribution round unavailable")).toBeVisible();
    expect(screen.queryByRole("definition")).not.toBeInTheDocument();
  });

  it.each([
    fixture(10, 6, 5),
    fixture(10, 6, -1),
    fixture(10, 6, 0.5),
    fixture(Number.MAX_SAFE_INTEGER + 1, 6, 4),
    { ...fixture(10, 6, 4), success: false },
    { success: true, data: { round, stats: { assigned: 10, completed: 6 } } },
    { success: true, data: { ...fixture(10, 6, 4).data, round: { ...round, status: "unknown" } } },
  ])("rejects malformed or inconsistent snapshots", (payload) => {
    expect(interpretRoundReport(payload, round.id)).toEqual({ status: "error" });
  });

  it("withholds a snapshot for another round", () => {
    expect(interpretRoundReport(fixture(10, 6, 4), "f1880000-0000-4000-8000-000000000002")).toEqual(
      {
        status: "error",
      },
    );
  });

  it("shows a loading state during refresh and renders updated totals", async () => {
    let finish!: () => void;
    refresh.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const view = render(
      <ReportsScreen result={interpretRoundReport(fixture(10, 6, 4), round.id)} />,
    );
    const button = screen.getByRole("button", { name: "Refresh report" });
    fireEvent.click(button);
    expect(refresh).toHaveBeenCalledOnce();
    expect(button).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(screen.queryByRole("definition")).not.toBeInTheDocument();
    await act(async () => {
      view.rerender(<ReportsScreen result={interpretRoundReport(fixture(10, 7, 3), round.id)} />);
      finish();
    });
    expect(screen.getAllByRole("definition").map((metric) => metric.textContent)).toEqual([
      "10",
      "7",
      "3",
    ]);
  });

  it("withholds totals on error and retries the server read", () => {
    render(<ReportsScreen result={{ status: "error" }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The report could not be loaded");
    expect(screen.queryByRole("definition")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("withholds totals when the service is unavailable and allows retry", () => {
    render(<ReportsScreen result={{ status: "unavailable" }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Reporting service unavailable");
    expect(screen.queryByRole("definition")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});
