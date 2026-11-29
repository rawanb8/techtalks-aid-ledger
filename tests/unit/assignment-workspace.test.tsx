import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BeneficiaryAssignment } from "../../src/features/distributions/components/BeneficiaryAssignment";
import { renderDistributionApp } from "../helpers/distribution-test-app";
import { MOCK_BENEFICIARIES } from "../../src/features/distributions/mock-beneficiaries";
import { MOCK_DISTRIBUTIONS } from "../../src/features/distributions/mock-data";
import type { DemoBeneficiary } from "../../src/features/distributions/types";

afterEach(cleanup);
const records: DemoBeneficiary[] = Array.from({ length: 62 }, (_, i) => ({
  id: `test-hh-${String(i).padStart(3, "0")}`,
  family_name: `Household ${String(i).padStart(3, "0")}`,
  area: i % 2 === 0 ? "Meadow District" : "Cloud Valley",
  status: i === 3 ? "inactive" : i === 4 ? "duplicate" : "active",
  pendingDuplicateReview: i === 2,
}));
const round = {
  ...MOCK_DISTRIBUTIONS[1],
  assigned: 2,
  completed: 0,
  assignedBeneficiaryIds: [records[0].id, records[1].id],
};
const props = {
  round,
  beneficiaries: records,
  assignedIds: round.assignedBeneficiaryIds,
  onConfirm: vi.fn(),
  onCancel: vi.fn(),
};
const results = () => screen.getByRole("list", { name: "Household results" });
const pageControls = () =>
  within(screen.getByRole("navigation", { name: "Household results pagination" }));
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });
}
function review() {
  fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
}

describe("assignment workspace at scale", () => {
  it("rechecks assignments added during review and confirms only the remaining new households once", () => {
    const onConfirm = vi.fn();
    const view = render(<BeneficiaryAssignment {...props} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByLabelText("Household 002"));
    fireEvent.click(screen.getByLabelText("Household 005"));
    review();
    view.rerender(
      <BeneficiaryAssignment
        {...props}
        assignedIds={[...props.assignedIds, records[2].id]}
        onConfirm={onConfirm}
      />,
    );
    const roster = screen.getByRole("region", { name: "Selected household list" });
    expect(within(roster).queryByText("Household 002")).not.toBeInTheDocument();
    expect(within(roster).getByText("Household 005")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith([records[5].id]);
    expect(screen.getByRole("button", { name: "Review assignments" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Confirm assignments" })).not.toBeInTheDocument();
  });

  it("renders bounded pages, resets on search and sort, handles empty results, and offers size options", () => {
    render(<BeneficiaryAssignment {...props} />);
    expect(within(results()).getAllByRole("listitem")).toHaveLength(25);
    expect(pageControls().getByText("Showing 1–25 of 62 households")).toBeInTheDocument();
    fireEvent.click(pageControls().getByRole("button", { name: "Next" }));
    expect(pageControls().getByText("Page 2 of 3")).toBeInTheDocument();
    change("Sort households", "name-desc");
    expect(pageControls().getByText("Page 1 of 3")).toBeInTheDocument();
    expect(within(results()).getAllByRole("listitem")[0]).toHaveTextContent("Household 061");
    change("Households per page", "50");
    expect(within(results()).getAllByRole("listitem")).toHaveLength(50);
    change("Households per page", "100");
    expect(within(results()).getAllByRole("listitem")).toHaveLength(62);
    change("Search households", "  HOUSEHOLD   002  ");
    expect(within(results()).getAllByRole("listitem")).toHaveLength(1);
    change("Search households", "missing");
    expect(screen.getByText("No households match")).toBeInTheDocument();
    expect(pageControls().getByText("Showing 0–0 of 0 households")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(within(results()).getAllByRole("listitem")).toHaveLength(62);
    expect(screen.queryByRole("option", { name: "Newest registrations" })).not.toBeInTheDocument();
  });

  it("combines filters and excludes unavailable households from page and cross-page bulk selection", () => {
    const onConfirm = vi.fn();
    render(<BeneficiaryAssignment {...props} onConfirm={onConfirm} />);
    expect(screen.getByLabelText("Household 000")).toBeDisabled();
    expect(screen.getByLabelText("Household 003")).toBeDisabled();
    expect(screen.getByLabelText("Household 004")).toBeDisabled();
    const selectPage = screen.getByRole("checkbox", { name: /Select all eligible on this page/ });
    fireEvent.click(screen.getByLabelText("Household 002"));
    expect(selectPage).toBePartiallyChecked();
    fireEvent.click(selectPage);
    expect(selectPage).toBeChecked();
    expect(screen.getByRole("complementary", { name: "Selection summary" })).toHaveTextContent(
      "21 households selected",
    );
    fireEvent.click(pageControls().getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Select all eligible on this page/ }));
    fireEvent.click(screen.getByRole("button", { name: "Deselect this page" }));
    expect(screen.getByRole("complementary")).toHaveTextContent("21 households selected");
    change("Location", "Meadow District");
    change("Household status", "active");
    change("Eligibility", "eligible");
    change("Round assignment", "unassigned");
    expect(screen.getByRole("complementary")).toHaveTextContent("10 outside current filters");
    fireEvent.click(screen.getByRole("button", { name: /Select all eligible matching results/ }));
    // 29 eligible Meadow households + 10 already selected Cloud households.
    expect(screen.getByRole("complementary")).toHaveTextContent("39 households selected");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear all selections" }));
    fireEvent.click(screen.getByRole("button", { name: /Select all eligible matching results/ }));
    expect(screen.getByRole("complementary")).toHaveTextContent("58 households selected");
    review();
    expect(screen.getByRole("heading", { level: 1, name: "Review assignments" })).toHaveFocus();
    expect(screen.getByText("58 households to assign")).toBeInTheDocument();
    expect(
      screen.getByText(/Each new assignment starts with a pending pickup/),
    ).toBeInTheDocument();
    const roster = screen.getByRole("region", { name: "Selected household list" });
    expect(within(roster).getAllByRole("listitem")).toHaveLength(25);
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith(
      records
        .slice(2)
        .filter((record) => record.status === "active")
        .map((record) => record.id),
    );
  });

  it("keeps hidden selections across pages, search, filters and sorting; inspects and removes them; returns from review", () => {
    render(<BeneficiaryAssignment {...props} />);
    fireEvent.click(screen.getByLabelText("Household 002"));
    change("Search households", "Cloud Valley");
    expect(screen.getByRole("complementary")).toHaveTextContent("1 outside current filters");
    change("Sort households", "name-desc");
    fireEvent.click(pageControls().getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Show selected households" }));
    expect(screen.getByRole("checkbox", { name: "Selected households only" })).toBeChecked();
    expect(screen.getByLabelText("Household 002")).toBeChecked();
    review();
    fireEvent.click(screen.getByRole("button", { name: "Back to selection" }));
    expect(screen.getByRole("button", { name: "Review assignments" })).toHaveFocus();
    expect(screen.getByLabelText("Household 002")).toBeChecked();
    fireEvent.click(screen.getByLabelText("Household 002"));
    expect(screen.getByRole("button", { name: "Review assignments" })).toBeDisabled();
    expect(screen.getByText("No households match")).toBeInTheDocument();
  });

  it("drops newly ineligible selections before review confirmation and blocks a round that becomes read-only", () => {
    const onConfirm = vi.fn();
    const { rerender } = render(<BeneficiaryAssignment {...props} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByLabelText("Household 002"));
    review();
    rerender(
      <BeneficiaryAssignment
        {...props}
        beneficiaries={records.map((record) =>
          record.id === records[2].id ? { ...record, status: "inactive" } : record,
        )}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByRole("button", { name: "Confirm assignments" })).toBeDisabled();
    rerender(
      <BeneficiaryAssignment
        {...props}
        round={{ ...round, status: "completed" }}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.queryByRole("button", { name: "Confirm assignments" })).not.toBeInTheDocument();
    expect(screen.getByText(/read-only/)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("keeps a focus target after removing the final review selection and can cancel from review", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<BeneficiaryAssignment {...props} onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.click(screen.getByLabelText("Household 002"));
    review();
    fireEvent.click(screen.getByRole("button", { name: "Remove Household 002 (test-hh-002)" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "No households selected. Return to selection to choose households.",
    );
    expect(screen.getByRole("button", { name: "Confirm assignments" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Back to selection" }));
    expect(screen.getByRole("searchbox", { name: /Search households/ })).toHaveFocus();
    fireEvent.click(screen.getByLabelText("Household 002"));
    review();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("uses 500 fixtures by default, bulk assigns all eligible IDs, and preserves completed pickups", () => {
    renderDistributionApp();
    fireEvent.click(screen.getByRole("link", { name: "Emergency Family Assistance" }));
    fireEvent.click(screen.getByRole("link", { name: "Assign beneficiaries" }));
    expect(within(results()).getAllByRole("listitem")).toHaveLength(25);
    const expected = MOCK_BENEFICIARIES.filter(
      (record) =>
        record.status === "active" &&
        !MOCK_DISTRIBUTIONS[1].assignedBeneficiaryIds?.includes(record.id),
    ).length;
    expect(screen.getByText(new RegExp(`${expected} eligible matches`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Select all eligible matching results/ }));
    review();
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    for (const [label, count] of [
      ["Assigned households", 40 + expected],
      ["Completed pickups", 26],
      ["Pending pickups", 14 + expected],
    ] as const) {
      expect(screen.getByText(label, { selector: "dt" }).nextElementSibling).toHaveTextContent(
        String(count),
      );
    }
    expect(screen.getByRole("heading", { name: "Emergency Family Assistance" })).toHaveFocus();
  });
});

describe("unavailable household states", () => {
  it("explains why no matching households can be selected without hiding their eligibility reasons", () => {
    render(
      <BeneficiaryAssignment {...props} beneficiaries={[records[0], records[3], records[4]]} />,
    );
    expect(screen.getByText("No eligible households in these results.")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.getByLabelText("Household 000")).toBeDisabled();
    expect(screen.getByLabelText("Household 003")).toHaveAccessibleDescription(/Inactive/);
    expect(screen.getByLabelText("Household 004")).toHaveAccessibleDescription(
      /Confirmed duplicate/,
    );
    expect(
      screen.getByRole("button", { name: /Select all eligible matching results/ }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Review assignments" })).toBeDisabled();
  });
});
