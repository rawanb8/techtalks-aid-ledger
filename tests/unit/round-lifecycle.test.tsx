import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { transitionRound } from "../../src/features/distributions/activate-round";
import { AuthoritativeDistributionDetails } from "../../src/features/distributions/components/AuthoritativeDistributionDetails";
import {
  DistributionReadError,
  type DistributionReadAdapter,
} from "../../src/features/distributions/distribution-read";
import type { DistributionRound } from "../../src/features/distributions/types";

const mocks = vi.hoisted(() => ({ user: vi.fn(), invoke: vi.fn() }));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({
    auth: { getSession: mocks.user },
    functions: { invoke: mocks.invoke },
  }),
}));
const round: DistributionRound = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Synthetic lifecycle round",
  distribution_date: "2026-12-13",
  status: "planned",
};
const assignment = {
  id: "assignment",
  round_id: round.id,
  beneficiary_id: "household",
  assigned_at: "2026-12-01T09:00:00Z",
  beneficiary: {
    id: "household",
    family_name: "Historical household",
    area: "North",
    status: "inactive" as const,
  },
  pickup: { id: "pickup", picked_up_at: "2026-12-02T10:00:00Z" },
};
function adapter(status: DistributionRound["status"]) {
  return {
    subscribeToSession(onChange: (authenticated: boolean) => void) {
      onChange(true);
      return () => {};
    },
    list: vi.fn<DistributionReadAdapter["list"]>(),
    detail: vi.fn<DistributionReadAdapter["detail"]>().mockResolvedValue({ ...round, status }),
    assignments: vi.fn<DistributionReadAdapter["assignments"]>().mockResolvedValue({
      rows: [assignment],
      page: 1,
      pageSize: 25,
      pageCount: 1,
      total: 1,
      pickupVisibility: "complete",
      pickupTotals: { completed: 1, pending: 0 },
    }),
  } satisfies DistributionReadAdapter;
}
const cases = [
  ["planned", "cancelled", "Cancel round", "Confirm cancellation"],
  ["active", "completed", "Complete round", "Confirm completion"],
] as const;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ data: { session: { access_token: "synthetic" } }, error: null });
});
afterEach(cleanup);

describe.each(cases)("%s to %s", (source, target, action, confirm) => {
  it("confirms explicitly, allows dismissal, prevents duplicate mutations and refreshes history", async () => {
    const client = adapter(source);
    let settle!: (value: unknown) => void;
    mocks.invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    render(
      <AuthoritativeDistributionDetails
        roundId={round.id}
        adapter={client}
        assignmentAction={() => <button>Assign households</button>}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: action }));
    expect(screen.getByText(/Assignment and pickup history will be preserved/)).toBeVisible();
    expect(mocks.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep round unchanged" }));
    expect(mocks.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: action }));
    const button = screen.getByRole("button", { name: confirm });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledOnce());
    expect(mocks.invoke).toHaveBeenCalledWith("manage-distribution-round", {
      body: { action: "transition", round_id: round.id, status: target },
      timeout: 15_000,
    });
    expect(screen.getByRole("button", { name: "Keep round unchanged" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Activate round" })).toBeNull();
    client.detail.mockResolvedValue({ ...round, status: target });
    settle({
      data: { success: true, data: { round: { ...round, status: target } } },
      response: { status: 200 },
      error: null,
    });
    await screen.findByText(target === "cancelled" ? "Cancelled" : "Completed");
    await waitFor(() => expect(client.assignments).toHaveBeenCalledTimes(2));
    const history = screen.getByRole("list", { name: "Stored household assignments" });
    expect(within(history).getByText("Historical household")).toBeVisible();
    expect(within(history).getByText(/Collected/)).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /Cancel round|Complete round|Activate round|Assign households/,
      }),
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "Verify pickups" })).toBeNull();
  });

  it.each([true, false])(
    "recovers an uncertain response from persisted state (committed=%s), without replay",
    async (committed) => {
      const client = adapter(source);
      mocks.invoke.mockRejectedValueOnce(new Error("timeout after possible commit"));
      render(<AuthoritativeDistributionDetails roundId={round.id} adapter={client} />);
      fireEvent.click(await screen.findByRole("button", { name: action }));
      fireEvent.click(screen.getByRole("button", { name: confirm }));
      expect(await screen.findByText(/outcome unknown/)).toBeVisible();
      expect(screen.queryByRole("button", { name: confirm })).toBeNull();
      client.detail.mockResolvedValue({ ...round, status: committed ? target : source });
      fireEvent.click(screen.getByRole("button", { name: "Reload round status" }));
      await waitFor(() => expect(client.detail).toHaveBeenCalledTimes(2));
      if (committed) {
        await screen.findByText(target === "cancelled" ? "Cancelled" : "Completed");
        expect(screen.queryByRole("button", { name: action })).toBeNull();
      } else {
        await screen.findByRole("button", { name: action });
        expect(screen.queryByText(/success|successfully/i)).toBeNull();
      }
      expect(mocks.invoke).toHaveBeenCalledOnce();
    },
  );

  it("keeps actions unavailable when recovery reads fail, then retries only the read", async () => {
    const client = adapter(source);
    mocks.invoke.mockResolvedValueOnce({ error: { context: new Response(null, { status: 409 }) } });
    render(<AuthoritativeDistributionDetails roundId={round.id} adapter={client} />);
    fireEvent.click(await screen.findByRole("button", { name: action }));
    fireEvent.click(screen.getByRole("button", { name: confirm }));
    expect(await screen.findByText(/The round could not be/)).toBeVisible();
    client.detail.mockRejectedValueOnce(new DistributionReadError("request-failed"));
    fireEvent.click(screen.getByRole("button", { name: "Reload round status" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be loaded/);
    expect(screen.queryByRole("button", { name: action })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: action });
    expect(mocks.invoke).toHaveBeenCalledOnce();
  });

  it("withholds success for malformed receipts and server errors and respects session denial", async () => {
    for (const data of [
      null,
      { round: { ...round, status: source } },
      { round: { ...round, id: "wrong", status: target } },
    ]) {
      mocks.invoke.mockResolvedValueOnce({
        data: { success: true, data },
        response: { status: 200 },
      });
      expect(await transitionRound(round.id, target)).toBe("unknown");
    }
    mocks.invoke.mockResolvedValueOnce({ error: { context: new Response(null, { status: 503 }) } });
    expect(await transitionRound(round.id, target)).toBe("unknown");
    mocks.invoke.mockResolvedValueOnce({ error: { context: new Response(null, { status: 403 }) } });
    expect(await transitionRound(round.id, target)).toBe("rejected");
    mocks.user.mockResolvedValueOnce({ data: { session: null }, error: null });
    expect(await transitionRound(round.id, target)).toBe("rejected");
    expect(mocks.invoke).toHaveBeenCalledTimes(5);
  });
});

it.each(["planned", "active", "completed", "cancelled"] as const)(
  "offers only valid actions for %s",
  async (status) => {
    render(<AuthoritativeDistributionDetails roundId={round.id} adapter={adapter(status)} />);
    await screen.findByRole("heading", { name: round.name });
    expect(!!screen.queryByRole("button", { name: "Cancel round" })).toBe(status === "planned");
    expect(!!screen.queryByRole("button", { name: "Complete round" })).toBe(status === "active");
    expect(mocks.invoke).not.toHaveBeenCalled();
  },
);
