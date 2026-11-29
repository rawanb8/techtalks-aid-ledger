import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { renderDistributionApp } from "../helpers/distribution-test-app";
import { MOCK_BENEFICIARIES } from "../../src/features/distributions/mock-beneficiaries";
import { MOCK_DISTRIBUTIONS } from "../../src/features/distributions/mock-data";

afterEach(cleanup);
const pool = MOCK_BENEFICIARIES.slice(0, 5);
const click = (name: string, role: "button" | "link" = "button") =>
  fireEvent.click(screen.getByRole(role, { name }));
function openDetails(name = "Emergency Family Assistance") {
  click(name, "link");
}
function openPicker() {
  click("Assign beneficiaries", "link");
}
function confirm() {
  click("Review assignments");
  expect(screen.getByRole("heading", { name: "Review assignments" })).toHaveFocus();
  click("Confirm assignments");
}
function counts(assigned: number, completed: number, pending: number) {
  for (const [label, count] of [
    ["Assigned households", assigned],
    ["Completed pickups", completed],
    ["Pending pickups", pending],
  ] as const)
    expect(screen.getByText(label, { selector: "dt" }).nextElementSibling).toHaveTextContent(
      new RegExp(`^${count}$`),
    );
}

describe("beneficiary assignments through dedicated routes", () => {
  it.each(["Winter Food Distribution", "Emergency Family Assistance"])(
    "cancels %s assignments without changes and starts a fresh selection",
    (name) => {
      renderDistributionApp({ beneficiaries: pool });
      openDetails(name);
      openPicker();
      expect(screen.getByRole("heading", { name: "Assign beneficiaries" })).toHaveFocus();
      expect(screen.getByText(name, { selector: "p" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Review assignments" })).toBeDisabled();
      for (const record of pool.slice(0, 3))
        expect(screen.getByLabelText(record.family_name)).toBeEnabled();
      expect(screen.getByLabelText("Cloud household")).toBeDisabled();
      expect(screen.getByLabelText("Cloud household")).toHaveAccessibleDescription(
        /Inactive households cannot be assigned/,
      );
      expect(screen.getByLabelText("Pebble household")).toBeDisabled();
      expect(screen.getByLabelText("Pebble household")).toHaveAccessibleDescription(
        /Confirmed duplicate/,
      );
      expect(screen.getByLabelText("Comet household")).toHaveAccessibleDescription(
        /Pending duplicate review does not block/,
      );
      fireEvent.click(screen.getByLabelText("Lantern household"));
      click("Back to round");
      counts(
        name === "Emergency Family Assistance" ? 40 : 24,
        name === "Emergency Family Assistance" ? 26 : 0,
        name === "Emergency Family Assistance" ? 14 : 24,
      );
      openPicker();
      expect(screen.getByLabelText("Lantern household")).not.toBeChecked();
      click("Back to distributions", "link");
      expect(screen.getByRole("link", { name: "Create distribution round" })).toBeVisible();
    },
  );
  it.each(["November Relief Distribution", "Community Aid Round"])(
    "keeps %s read-only, including direct assignment URLs",
    (name) => {
      const round = MOCK_DISTRIBUTIONS.find((round) => round.name === name)!;
      const view = renderDistributionApp({ beneficiaries: pool });
      openDetails(name);
      expect(screen.queryByRole("link", { name: "Assign beneficiaries" })).not.toBeInTheDocument();
      expect(screen.getByText(/read-only.*cannot be assigned/)).toBeInTheDocument();
      if (round.assigned === 0) expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      view.unmount();
      renderDistributionApp({ url: `/distributions/${round.id}/assign`, beneficiaries: pool });
      expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
      expect(screen.getByText(/read-only.*cannot be assigned/)).toBeInTheDocument();
      click("Back to distributions", "link");
    },
  );
  it("deduplicates confirmed assignments per round, preserves completed pickups and resets only at session end", () => {
    const fixtures = structuredClone(MOCK_DISTRIBUTIONS);
    const view = renderDistributionApp({ beneficiaries: pool });
    openDetails();
    openPicker();
    fireEvent.click(screen.getByLabelText("Lantern household"));
    fireEvent.click(screen.getByLabelText("Comet household"));
    confirm();
    counts(42, 26, 16);
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "42");
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "26");
    expect(screen.getByRole("status")).toHaveTextContent(
      "2 households assigned to Emergency Family Assistance.",
    );
    openPicker();
    for (const name of ["Lantern household", "Comet household"]) {
      expect(screen.getByLabelText(name)).toBeDisabled();
      expect(screen.getByLabelText(name)).toHaveAccessibleDescription(/Already assigned/);
    }
    fireEvent.click(screen.getByLabelText("Meadow household"));
    confirm();
    counts(43, 26, 17);
    click("Back to distributions", "link");
    openDetails("Winter Food Distribution");
    counts(24, 0, 24);
    openPicker();
    expect(screen.getByLabelText("Lantern household")).toBeEnabled();
    fireEvent.click(screen.getByLabelText("Lantern household"));
    confirm();
    counts(25, 0, 25);
    expect(MOCK_DISTRIBUTIONS).toEqual(fixtures);
    view.unmount();
    renderDistributionApp({ beneficiaries: pool });
    openDetails();
    counts(40, 26, 14);
  });
  it("encodes supplied round IDs safely in links", () => {
    renderDistributionApp({
      rounds: [{ ...MOCK_DISTRIBUTIONS[0], id: 'demo:round["special"]' }],
      beneficiaries: pool,
    });
    openDetails("Winter Food Distribution");
    openPicker();
    fireEvent.click(screen.getByLabelText("Lantern household"));
    confirm();
    counts(25, 0, 25);
  });
});

it("retains a long household name through selection, confirmation and the round overview", () => {
  const longName = `Household${"x".repeat(140)}`;
  renderDistributionApp({ beneficiaries: [{ ...pool[0], family_name: longName }] });
  openDetails();
  openPicker();
  fireEvent.click(screen.getByRole("checkbox", { name: longName }));
  confirm();
  counts(41, 26, 15);
  expect(screen.getByText(`${longName} · ${pool[0].area}`)).toBeInTheDocument();
});
