import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthoritativeDistributionDetails } from "../../src/features/distributions/components/AuthoritativeDistributionDetails";
import { AuthoritativeDistributionList } from "../../src/features/distributions/components/AuthoritativeDistributionList";
import type {
  DistributionPage,
  DistributionReadAdapter,
  RoundAssignmentPage,
} from "../../src/features/distributions/distribution-read";
import type { DistributionRound } from "../../src/features/distributions/types";

const round = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Winter aid (north)",
  distribution_date: "2026-12-10",
  status: "active",
} satisfies DistributionRound;

function page<T>(
  rows: readonly T[],
  total = rows.length,
  page = 1,
  pageSize = 15,
): DistributionPage<T> {
  return { rows, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

function adapter() {
  return {
    subscribeToSession(onChange: (authenticated: boolean) => void) {
      onChange(true);
      return () => undefined;
    },
    list: vi.fn<DistributionReadAdapter["list"]>().mockResolvedValue(page([round])),
    detail: vi.fn<DistributionReadAdapter["detail"]>().mockResolvedValue(round),
    assignments: vi.fn<DistributionReadAdapter["assignments"]>().mockResolvedValue(page([])),
  } satisfies DistributionReadAdapter;
}

describe("round workflow navigation", () => {
  it.each(["active", "completed", "cancelled", "planned"] as const)(
    "preserves reporting and applicable pickup navigation for %s rounds",
    async (status) => {
      const client = adapter();
      client.detail.mockResolvedValue({ ...round, status });
      render(<AuthoritativeDistributionDetails roundId={round.id} adapter={client} />);
      expect(await screen.findByRole("link", { name: "View report" })).toHaveAttribute(
        "href",
        `/reports?round_id=${round.id}`,
      );
      if (status === "active") {
        expect(screen.getByRole("link", { name: "Verify pickups" })).toHaveAttribute(
          "href",
          `/verify?round_id=${round.id}`,
        );
      } else {
        expect(screen.queryByRole("link", { name: "Verify pickups" })).not.toBeInTheDocument();
      }
    },
  );
});

describe("authoritative distribution list", () => {
  it("uses returned ranges, combines controls, resets paging and retries the same filtered query", async () => {
    const client = adapter();
    const rows = Array.from({ length: 15 }, (_, i) => ({ ...round, id: `fixture-${i}` }));
    client.list.mockResolvedValueOnce(page(rows, 16)).mockResolvedValueOnce(page([round], 16, 2));
    render(<AuthoritativeDistributionList adapter={client} />);
    expect(await screen.findByText("Showing 1–15 of 16 rounds")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.queryByText("Total rounds")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Showing 16–16 of 16 rounds")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(client.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2 }),
      expect.any(AbortSignal),
    );

    client.list.mockRejectedValueOnce(new Error("private upstream diagnostics"));
    const search = screen.getByRole("searchbox", { name: "Search rounds" });
    fireEvent.change(search, { target: { value: "  WiNtEr (n" } });
    fireEvent.change(search, { target: { value: "  WiNtEr (north)  " } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "active" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Distribution data could not be loaded",
    );
    expect(screen.queryByText(/private upstream/)).not.toBeInTheDocument();
    expect(client.list).toHaveBeenCalledTimes(3);
    const query = { search: "WiNtEr (north)", page: 1, status: "active", sort: "date-desc" };
    expect(client.list).toHaveBeenLastCalledWith(query, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Showing 1–1 of 1 rounds")).toBeInTheDocument();
    expect(client.list).toHaveBeenLastCalledWith(query, expect.any(AbortSignal));

    client.list.mockResolvedValueOnce(page([]));
    fireEvent.change(screen.getByLabelText("Sort rounds"), { target: { value: "name-asc" } });
    expect(await screen.findByText("No rounds match")).toBeInTheDocument();
    expect(client.list).toHaveBeenLastCalledWith(
      { ...query, sort: "name-asc" },
      expect.any(AbortSignal),
    );
    client.list.mockResolvedValueOnce(page([]));
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("No distribution rounds")).toBeInTheDocument();
  });

  it("debounces search changes before issuing one normalized request", async () => {
    const client = adapter();
    render(<AuthoritativeDistributionList adapter={client} />);
    await screen.findByText("Showing 1–1 of 1 rounds");
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "W" } });
    fireEvent.change(search, { target: { value: " Winter  " } });
    await waitFor(() => expect(client.list).toHaveBeenCalledTimes(2));
    expect(client.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "Winter", page: 1 }),
      expect.any(AbortSignal),
    );
    fireEvent.change(search, { target: { value: "Winter " } });
    expect(client.list).toHaveBeenCalledTimes(2);
  });
});

const assignment = {
  id: "fixture-assignment",
  round_id: round.id,
  beneficiary_id: "hidden-household-id",
  assigned_at: "2026-12-01T09:00:00Z",
  beneficiary: {
    id: "hidden-household-id",
    family_name: "Lantern household",
    area: "North district",
    status: "inactive" as const,
  },
  pickup: null,
};

describe("authoritative distribution detail", () => {
  it("keeps historical and hidden assignments and never assumes RLS-hidden pickups are pending", async () => {
    const client = adapter();
    client.assignments.mockResolvedValue(
      page(
        [
          assignment,
          {
            ...assignment,
            id: "second-assignment",
            beneficiary: null,
            pickup: { id: "hidden-pickup", picked_up_at: "2026-12-02T10:00:00Z" },
          },
        ],
        53,
        1,
        25,
      ),
    );
    render(<AuthoritativeDistributionDetails roundId={round.id} adapter={client} />);
    const assignments = await screen.findByRole("list", { name: "Stored household assignments" });
    expect(within(assignments).getByText("Lantern household")).toBeVisible();
    expect(within(assignments).getByText("Household details unavailable")).toBeVisible();
    expect(within(assignments).getByText(/Pickup status unavailable/)).toBeVisible();
    expect(within(assignments).getByText(/Collected/)).toBeVisible();
    expect(screen.getByText("53")).toBeVisible();
    expect(screen.getAllByText("Unavailable")).toHaveLength(2);
    expect(screen.queryByText("Pending pickup")).not.toBeInTheDocument();
    expect(screen.queryByText(/hidden-household-id|hidden-pickup/)).not.toBeInTheDocument();
    const authorized: RoundAssignmentPage = {
      ...page([assignment], 53, 2, 25),
      pickupVisibility: "complete",
      pickupTotals: { completed: 26, pending: 25 },
    };
    client.assignments.mockResolvedValueOnce(authorized);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Ineligible for pickup")).toBeVisible();
    expect(screen.getByText("26")).toBeVisible();
    expect(screen.getByText("25")).toBeVisible();
  });

  it("retries assignment failures and hides the assignment action for closed or missing rounds", async () => {
    const client = adapter();
    client.detail
      .mockResolvedValueOnce({ ...round, status: "completed" })
      .mockResolvedValueOnce(null);
    client.assignments.mockRejectedValueOnce(new Error("permission diagnostics"));
    const action = () => <button>Assign households</button>;
    const { rerender } = render(
      <AuthoritativeDistributionDetails
        roundId={round.id}
        adapter={client}
        assignmentAction={action}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
    expect(screen.queryByRole("button", { name: "Assign households" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No households assigned yet")).toBeVisible();
    rerender(
      <AuthoritativeDistributionDetails
        roundId="10000000-0000-4000-8000-000000000002"
        adapter={client}
        assignmentAction={action}
      />,
    );
    expect(await screen.findByRole("heading", { name: "Round not available" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Assign households" })).not.toBeInTheDocument();
    expect(client.assignments).toHaveBeenCalledTimes(2);
  });
});
