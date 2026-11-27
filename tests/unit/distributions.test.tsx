import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DistributionList } from "../../src/features/distributions/components/DistributionList";
import { MOCK_DISTRIBUTIONS } from "../../src/features/distributions/mock-data";

afterEach(cleanup);

function expectStat(label: string, value: number) {
  const term = screen.getByText(label, { selector: "dt" });
  expect(term.nextElementSibling).toHaveTextContent(String(value));
}

describe("distribution rounds prototype", () => {
  it("shows synthetic rounds, derived summary counts and each status filter", () => {
    render(<DistributionList />);
    expectStat("Total rounds", 4);
    expectStat("Planned", 1);
    expectStat("Active", 1);
    expectStat("Completed", 1);
    expectStat("Cancelled", 1);
    const filter = screen.getByRole("combobox", { name: "Status" });
    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);

    for (const round of MOCK_DISTRIBUTIONS) {
      fireEvent.change(filter, { target: { value: round.status } });
      expect(within(list).getAllByRole("listitem")).toHaveLength(1);
      expect(within(list).getByRole("heading", { name: round.name })).toBeInTheDocument();
      expect(within(list).getByText(new RegExp(`^${round.status}$`, "i"))).toBeInTheDocument();
      expect(within(list).getByText(`${round.assigned} households assigned`)).toBeInTheDocument();
    }

    fireEvent.change(filter, { target: { value: "all" } });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
  });

  it("shows zero summary counts and an empty state when no rounds are supplied", () => {
    render(<DistributionList rounds={[]} />);
    expectStat("Total rounds", 0);
    expectStat("Planned", 0);
    expectStat("Active", 0);
    expectStat("Completed", 0);
    expectStat("Cancelled", 0);
    expect(screen.getByText("No demonstration rounds")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows active round progress and restores the filter and focus on return", () => {
    render(<DistributionList />);
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "active" } });
    const buttonName = "View details for Emergency Family Assistance";
    fireEvent.click(screen.getByRole("button", { name: buttonName }));

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Emergency Family Assistance",
    );
    expect(screen.getByText("27 November 2026")).toHaveAttribute("datetime", "2026-11-27");
    expectStat("Assigned households", 40);
    expectStat("Completed pickups", 26);
    expectStat("Pending pickups", 14);
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "65");
    expect(screen.getByText("65% complete")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Distribution details for Emergency Family Assistance" }),
    ).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Back to distributions" }));
    expect(screen.getByLabelText("Status")).toHaveValue("active");
    expect(screen.getByRole("button", { name: buttonName })).toHaveFocus();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("handles the zero-assignment cancelled round without invalid progress", () => {
    render(<DistributionList />);
    fireEvent.click(screen.getByRole("button", { name: "View details for Community Aid Round" }));
    expectStat("Assigned households", 0);
    expectStat("Completed pickups", 0);
    expectStat("Pending pickups", 0);
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "0");
    expect(screen.getByText("0% complete")).toBeInTheDocument();
    expect(screen.getByText(/No households are assigned/)).toBeInTheDocument();
  });

  it("offers a filter reset for empty results and derives counts from its supplied rounds", () => {
    render(<DistributionList rounds={[MOCK_DISTRIBUTIONS[0]]} />);
    expectStat("Total rounds", 1);
    expectStat("Active", 0);
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "active" } });
    expect(screen.getByText("No rounds match this status")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all rounds" }));
    expect(screen.getByLabelText("Status")).toHaveValue("all");
    expect(screen.getByRole("heading", { name: MOCK_DISTRIBUTIONS[0].name })).toBeInTheDocument();
  });
});
