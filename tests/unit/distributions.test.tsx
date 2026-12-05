import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { renderDistributionApp, navigation } from "../helpers/distribution-test-app";
import { MOCK_DISTRIBUTIONS } from "../../src/features/distributions/mock-data";
import { MOCK_BENEFICIARIES } from "../../src/features/distributions/mock-beneficiaries";

afterEach(cleanup);
const pool = MOCK_BENEFICIARIES.slice(0, 5);
const paginatedRounds = Array.from({ length: 17 }, (_, i) => ({
  ...MOCK_DISTRIBUTIONS[0],
  id: `round-${i}`,
  name: `Round ${String(i).padStart(2, "0")}`,
  status: i < 16 ? ("planned" as const) : ("completed" as const),
}));
const click = (name: string, role: "button" | "link" = "button") =>
  fireEvent.click(screen.getByRole(role, { name }));
function stat(label: string, count: number) {
  expect(screen.getByText(label, { selector: "dt" }).nextElementSibling).toHaveTextContent(
    new RegExp(`^${count}$`),
  );
}
function details(name = "New food round") {
  fireEvent.change(screen.getByLabelText(/^Round name/), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/^Distribution date/), {
    target: { value: "2026-12-10" },
  });
  click("Continue to households");
}
function start() {
  click("Create distribution round", "link");
}
function finish() {
  click("Review distribution", "link");
  click("Create distribution round");
}

describe("routed distribution management", () => {
  it("resets list pagination when searching", () => {
    renderDistributionApp({ rounds: paginatedRounds });
    click("Next");
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search rounds"), { target: { value: "Round 00" } });
    expect(screen.getByRole("link", { name: "Round 00" })).toBeVisible();
    expect(screen.getByText(/Showing 1–1 of 1 rounds/)).toBeInTheDocument();
  });

  it("resets list pagination when filtering by status", () => {
    renderDistributionApp({ rounds: paginatedRounds });
    click("Next");
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "planned" } });
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  });

  it("resets list pagination when changing sort order", () => {
    renderDistributionApp({ rounds: paginatedRounds });
    click("Next");
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Sort rounds"), { target: { value: "name" } });
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByRole("row")[1]).toHaveTextContent("Round 00");
  });

  it("clears the status filter and reveals a newly created round", () => {
    renderDistributionApp({ beneficiaries: pool });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "completed" } });
    start();
    details("Visible new plan");
    finish();
    expect(screen.getByLabelText("Status")).toHaveValue("all");
    expect(screen.getByRole("link", { name: "Visible new plan" })).toBeVisible();
  });

  it("discards an unfinished draft from the list while retaining confirmed assignments and pickups", () => {
    renderDistributionApp({ beneficiaries: pool });
    click("Emergency Family Assistance", "link");
    click("Assign beneficiaries", "link");
    fireEvent.click(screen.getByLabelText("Lantern household"));
    click("Review assignments");
    click("Confirm assignments");
    click("Back to distributions", "link");
    start();
    details("Discard this plan");
    fireEvent.click(screen.getByLabelText("Comet household"));
    click("Back to distributions", "link");
    click("Discard draft");
    expect(screen.queryByRole("link", { name: "Continue draft" })).not.toBeInTheDocument();
    stat("Total rounds", 4);
    click("Emergency Family Assistance", "link");
    stat("Assigned households", 41);
    stat("Completed pickups", 26);
    stat("Pending pickups", 15);
    click("Back to distributions", "link");
    start();
    expect(screen.getByLabelText(/^Round name/)).toHaveValue("");
    expect(screen.getByLabelText(/^Distribution date/)).toHaveValue("");
    details("Fresh plan after discard");
    expect(screen.getByLabelText("Comet household")).not.toBeChecked();
  });

  it("shows a compact table, status counts including cancelled, search and date/name sorting", () => {
    renderDistributionApp();
    for (const [label, count] of [
      ["Total rounds", 4],
      ["Planned", 1],
      ["Active", 1],
      ["Completed", 1],
      ["Cancelled", 1],
    ] as const)
      stat(label, count);
    expect(screen.getByText("Demo workspace")).toBeInTheDocument();
    const table = screen.getByRole("table");
    for (const round of MOCK_DISTRIBUTIONS) {
      fireEvent.change(screen.getByLabelText("Status"), { target: { value: round.status } });
      expect(within(table).getAllByRole("row")).toHaveLength(2);
      expect(within(table).getByRole("link", { name: round.name })).toHaveAttribute(
        "href",
        `/distributions/${round.id}`,
      );
    }
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "all" } });
    fireEvent.change(screen.getByLabelText("Search rounds"), {
      target: { value: "  EMERGENCY  " },
    });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Search rounds"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Sort rounds"), { target: { value: "name" } });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("Community Aid Round");
    fireEvent.change(screen.getByLabelText("Sort rounds"), { target: { value: "date-asc" } });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("Community Aid Round");
    fireEvent.change(screen.getByLabelText("Search rounds"), { target: { value: "missing" } });
    expect(screen.getByText("No rounds match")).toBeInTheDocument();
    click("Clear filters");
    expect(screen.getByLabelText("Status")).toHaveValue("all");
  });

  it("creates a round and assignments continuously, preserves earlier edits and starts the next plan fresh", () => {
    const fixtures = structuredClone(MOCK_DISTRIBUTIONS);
    renderDistributionApp({ beneficiaries: pool });
    start();
    details("  Winter   food plan  ");
    fireEvent.click(screen.getByLabelText("Lantern household"));
    fireEvent.click(screen.getByLabelText("Comet household"));
    click("Review distribution", "link");
    expect(screen.getByText("Selected households", { selector: "h2" })).toBeInTheDocument();
    click("Edit round details", "link");
    expect(screen.getByLabelText(/^Round name/)).toHaveValue("Winter food plan");
    fireEvent.change(screen.getByLabelText(/^Round name/), {
      target: { value: "Edited food plan" },
    });
    click("Continue to households");
    expect(screen.getByLabelText("Lantern household")).toBeChecked();
    finish();
    expect(navigation.url).toBe("/distributions");
    stat("Total rounds", 5);
    stat("Planned", 2);
    click("Edited food plan", "link");
    stat("Assigned households", 2);
    stat("Completed pickups", 0);
    stat("Pending pickups", 2);
    click("Back to distributions", "link");
    start();
    expect(screen.getByLabelText(/^Round name/)).toHaveValue("");
    details("Second plan");
    expect(screen.getByLabelText("Lantern household")).not.toBeChecked();
    finish();
    stat("Total rounds", 6);
    click("Second plan", "link");
    stat("Assigned households", 0);
    expect(MOCK_DISTRIBUTIONS).toEqual(fixtures);
  });

  it("sidebar always opens the list, retains committed data across modules and supports back/forward", () => {
    renderDistributionApp({ beneficiaries: pool });
    start();
    details();
    fireEvent.click(screen.getByLabelText("Lantern household"));
    finish();
    click("New food round", "link");
    click("Assign beneficiaries", "link");
    const nav = within(screen.getByRole("navigation", { name: "Main navigation" }));
    fireEvent.click(nav.getByRole("link", { name: "Dashboard" }));
    expect(screen.getByRole("heading", { name: "Dashboard module" })).toBeInTheDocument();
    fireEvent.click(nav.getByRole("link", { name: "Distributions" }));
    expect(navigation.url).toBe("/distributions");
    expect(screen.getByRole("link", { name: "Create distribution round" })).toBeVisible();
    stat("Total rounds", 5);
    click("New food round", "link");
    stat("Assigned households", 1);
    act(() => navigation.back());
    expect(screen.getByRole("heading", { name: "Distributions" })).toHaveFocus();
    act(() => navigation.forward());
    stat("Assigned households", 1);
    click("Back to distributions", "link");
    start();
    details("Abandoned draft");
    act(() => navigation.back());
    expect(screen.getByLabelText(/^Round name/)).toHaveValue("Abandoned draft");
    act(() => navigation.forward());
    expect(screen.queryByRole("button", { name: /Review assignments/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review distribution" })).toBeVisible();
  });

  it("keeps a resumable draft, discards cancellation, and protects review URLs without valid details", () => {
    renderDistributionApp({ beneficiaries: pool });
    start();
    details("Unfinished plan");
    fireEvent.click(screen.getByLabelText("Lantern household"));
    click("Back to distributions", "link");
    stat("Total rounds", 4);
    click("Continue draft", "link");
    expect(screen.getByLabelText(/^Round name/)).toHaveValue("Unfinished plan");
    click("Continue to households");
    expect(screen.getByLabelText("Lantern household")).toBeChecked();
    click("Review distribution", "link");
    click("Cancel");
    stat("Total rounds", 4);
    expect(screen.queryByRole("link", { name: "Continue draft" })).not.toBeInTheDocument();
    start();
    expect(screen.getByLabelText(/^Round name/)).toHaveValue("");
    act(() => navigation.push("/distributions/new?step=review"));
    click("Enter round details", "link");
    expect(screen.getByRole("form", { name: "Round details" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create distribution round" }),
    ).not.toBeInTheDocument();
    click("Cancel");
    stat("Total rounds", 4);
  });

  it("supports empty data, repeated names, bounded round pagination and an unavailable round", () => {
    const view = renderDistributionApp({ rounds: [], beneficiaries: pool });
    stat("Total rounds", 0);
    expect(screen.getByText("No distribution rounds")).toBeInTheDocument();
    for (let count = 1; count <= 2; count++) {
      start();
      details("Food plan");
      finish();
      stat("Total rounds", count);
    }
    const links = screen.getAllByRole("link", { name: "Food plan" });
    expect(links[0].getAttribute("href")).not.toBe(links[1].getAttribute("href"));
    view.unmount();
    renderDistributionApp({
      rounds: Array.from({ length: 31 }, (_, i) => ({
        ...MOCK_DISTRIBUTIONS[0],
        id: `round-${i}`,
        name: `Round ${i}`,
      })),
    });
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(16);
    click("Next");
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    act(() => navigation.push("/distributions/missing"));
    expect(screen.getByText("Round not available")).toBeInTheDocument();
    click("Back to distributions", "link");
    expect(screen.getByRole("heading", { name: "Distributions" })).toBeInTheDocument();
  });
});
