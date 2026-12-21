import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activateRound } from "../../src/features/distributions/activate-round";
import { RoundActivation } from "../../src/features/distributions/components/RoundActivation";
import { subscribeDistributionRefresh } from "../../src/features/distributions/distribution-invalidation";

const mocks = vi.hoisted(() => ({ user: vi.fn(), invoke: vi.fn() }));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({
    auth: { getSession: mocks.user },
    functions: { invoke: mocks.invoke },
  }),
}));
const id = "10000000-0000-4000-8000-000000000001";
const round = {
  id,
  name: "Synthetic activation",
  status: "active",
  distribution_date: "2026-12-13",
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ data: { session: { access_token: "synthetic" } }, error: null });
  mocks.invoke.mockResolvedValue({
    data: { success: true, data: { round } },
    error: null,
    response: { status: 200 },
  });
});
afterEach(cleanup);

it("uses the approved transition endpoint and validates the receipt", async () => {
  expect(await activateRound(id)).toBe("confirmed");
  expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith("manage-distribution-round", {
    body: { action: "transition", round_id: id, status: "active" },
    timeout: 15_000,
  });
});

it("rejects invalid identifiers and missing staff sessions before invocation", async () => {
  expect(await activateRound("invalid")).toBe("rejected");
  mocks.user.mockResolvedValueOnce({ data: { session: null }, error: null });
  expect(await activateRound(id)).toBe("rejected");
  expect(mocks.invoke).not.toHaveBeenCalled();
});

it("preserves backend role denial", async () => {
  mocks.invoke.mockResolvedValueOnce({ error: { context: new Response(null, { status: 403 }) } });
  expect(await activateRound(id)).toBe("rejected");
});

it("withholds success for an invalid receipt or lost response and never replays", async () => {
  mocks.invoke.mockResolvedValueOnce({
    data: { success: true, data: { round: { ...round, status: "planned" } } },
    response: { status: 200 },
  });
  expect(await activateRound(id)).toBe("unknown");
  mocks.invoke.mockRejectedValueOnce(new Error("Lost response"));
  expect(await activateRound(id)).toBe("unknown");
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
});

it("requires confirmation, blocks double submission and invalidates stored reads", async () => {
  const refreshed = vi.fn();
  const unsubscribe = subscribeDistributionRefresh(refreshed);
  try {
    render(<RoundActivation roundId={id} />);
    fireEvent.click(screen.getByRole("button", { name: "Activate round" }));
    expect(mocks.invoke).not.toHaveBeenCalled();
    const confirm = screen.getByRole("button", { name: "Confirm activation" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(refreshed).toHaveBeenCalledOnce());
    expect(mocks.invoke).toHaveBeenCalledOnce();
  } finally {
    unsubscribe();
  }
});

it("requires authoritative readback after an uncertain activation", async () => {
  mocks.invoke.mockRejectedValueOnce(new Error("Lost response"));
  const refreshed = vi.fn();
  const unsubscribe = subscribeDistributionRefresh(refreshed);
  try {
    render(<RoundActivation roundId={id} />);
    fireEvent.click(screen.getByRole("button", { name: "Activate round" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm activation" }));
    expect(await screen.findByText(/Activation outcome unknown/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Confirm activation" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reload round status" }));
    expect(refreshed).toHaveBeenCalledOnce();
    expect(mocks.invoke).toHaveBeenCalledOnce();
  } finally {
    unsubscribe();
  }
});
