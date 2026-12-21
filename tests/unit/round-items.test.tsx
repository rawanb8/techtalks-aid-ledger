import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  aidItemReadAdapter,
  type AidItemReadAdapter,
} from "../../src/features/distributions/aid-items";
import { RoundItems } from "../../src/features/distributions/components/RoundItems";
import { StoredDistributionDetails } from "../../src/features/distributions/components/StoredDistributionDetails";
import {
  DistributionReadError,
  distributionReadAdapter,
} from "../../src/features/distributions/distribution-read";
import type { DistributionRound } from "../../src/features/distributions/types";
const mocks = vi.hoisted(() => ({ user: vi.fn(), invoke: vi.fn() }));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({
    auth: {
      getSession: mocks.user,
      onAuthStateChange: (notify: (event: string, session: unknown) => void) => {
        notify("INITIAL_SESSION", { access_token: "synthetic" });
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
    functions: { invoke: mocks.invoke },
  }),
}));
const round: DistributionRound = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Synthetic round",
  status: "planned",
  distribution_date: "2026-12-20",
};
const item = {
  id: "20000000-0000-4000-8000-000000000001",
  round_id: round.id,
  item_name: "Rice",
  quantity_per_family: 2,
};
const nextItem = { ...item, item_name: "Flour", quantity_per_family: 3 };
function adapter(status: DistributionRound["status"] = "planned") {
  return {
    subscribeToSession(notify: (signedIn: boolean) => void) {
      notify(true);
      return () => {};
    },
    load: vi
      .fn<AidItemReadAdapter["load"]>()
      .mockResolvedValue({ round: { ...round, status }, items: [item] }),
  } satisfies AidItemReadAdapter;
}
function fill(name = "Flour", quantity = "3") {
  fireEvent.change(screen.getByRole("textbox", { name: "Item name" }), { target: { value: name } });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Quantity per household" }), {
    target: { value: quantity },
  });
}
function save() {
  fireEvent.click(screen.getByRole("button", { name: "Save aid item" }));
}
function rejected(code: string, status = 409) {
  return {
    error: {
      context: Response.json(
        { success: false, error: { code, message: "private diagnostics" } },
        { status },
      ),
    },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ data: { session: { access_token: "synthetic" } }, error: null });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(["add", "edit", "remove"] as const)(
  "confirms %s using persisted data, blocks double writes and refreshes",
  async (action) => {
    const client = adapter();
    let finish!: (value: unknown) => void;
    mocks.invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<RoundItems roundId={round.id} adapter={client} />);
    await screen.findByText("Rice");
    if (action === "remove") {
      fireEvent.click(screen.getByRole("button", { name: "Remove Rice" }));
      expect(mocks.invoke).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Keep item" }));
      expect(mocks.invoke).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Remove Rice" }));
      const confirm = screen.getByRole("button", { name: "Confirm removal" });
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    } else {
      fireEvent.click(
        screen.getByRole("button", { name: action === "add" ? "Add aid item" : "Edit Rice" }),
      );
      if (action === "edit")
        expect(screen.getByRole("textbox", { name: "Item name" })).toHaveValue("Rice");
      fill();
      save();
      fireEvent.submit(screen.getByRole("form"));
      expect(screen.getByRole("button", { name: "Cancel edit" })).toBeDisabled();
    }
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: "Add aid item" })).toBeNull();
    const body = {
      round_id: round.id,
      action: action === "add" ? "create_item" : action === "edit" ? "update_item" : "delete_item",
      ...(action !== "add" ? { item_id: item.id } : {}),
      ...(action !== "remove" ? { item_name: "Flour", quantity_per_family: 3 } : {}),
    };
    expect(mocks.invoke).toHaveBeenCalledWith("manage-distribution-round", {
      method: "POST",
      timeout: 15_000,
      body,
    });
    // The read deliberately differs from the receipt: only persisted data is rendered.
    client.load.mockResolvedValue({
      round,
      items: action === "remove" ? [] : [{ ...nextItem, quantity_per_family: 4 }],
    });
    finish({
      data: {
        success: true,
        data: action === "remove" ? { round, removed_item_id: item.id } : { round, item: nextItem },
      },
      response: Response.json({}),
      error: null,
    });
    await waitFor(() => expect(client.load).toHaveBeenCalledTimes(2));
    if (action === "remove") await screen.findByText("No aid items yet.");
    else {
      expect(await screen.findByText("Flour")).toBeVisible();
      expect(screen.getByText("4 per household")).toBeVisible();
    }
    expect(mocks.invoke).toHaveBeenCalledOnce();
  },
);

it("validates inline, focuses invalid input and allows cancelling an edit", async () => {
  render(<RoundItems roundId={round.id} adapter={adapter()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Add aid item" }));
  save();
  expect(screen.getByRole("textbox", { name: "Item name" })).toHaveFocus();
  expect(screen.getAllByRole("alert")).toHaveLength(2);
  fill(" Rice ", "1.5");
  save();
  expect(screen.getByText(/already exists/)).toBeVisible();
  expect(screen.getByText(/whole number/)).toBeVisible();
  expect(mocks.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
  expect(screen.queryByRole("form")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit Rice" }));
  expect(screen.getByRole("spinbutton")).toHaveValue(2);
});

it.each(["active", "completed", "cancelled"] as const)(
  "keeps %s item data read-only",
  async (status) => {
    render(<RoundItems roundId={round.id} adapter={adapter(status)} />);
    expect(await screen.findByText("Rice")).toBeVisible();
    expect(screen.getByText("2 per household")).toBeVisible();
    expect(screen.getByText(/read-only/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  },
);

it.each([
  "ITEM_ALREADY_EXISTS",
  "ITEM_NOT_FOUND",
  "ROUND_ITEMS_LOCKED",
  "FORBIDDEN",
  "RATE_LIMITED",
])("handles %s without leaking diagnostics or allowing a blind retry", async (code) => {
  const client = adapter();
  mocks.invoke.mockResolvedValueOnce(
    rejected(
      code,
      code === "ITEM_NOT_FOUND"
        ? 404
        : code === "FORBIDDEN"
          ? 403
          : code === "RATE_LIMITED"
            ? 429
            : 409,
    ),
  );
  render(<RoundItems roundId={round.id} adapter={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Rice" }));
  fill();
  save();
  const reload = await screen.findByRole("button", { name: "Reload aid items" });
  expect(screen.queryByRole("form")).toBeNull();
  expect(screen.queryByRole("button", { name: "Add aid item" })).toBeNull();
  expect(screen.queryByText(/private diagnostics/)).toBeNull();
  client.load.mockResolvedValue({ round: { ...round, status: "active" }, items: [item] });
  fireEvent.click(reload);
  await screen.findByText(/read-only/);
  expect(mocks.invoke).toHaveBeenCalledOnce();
});

it.each([true, false])(
  "rereads after a lost create response (persisted=%s) without reporting success or replaying",
  async (committed) => {
    const client = adapter();
    mocks.invoke.mockRejectedValueOnce(new Error("timeout"));
    render(<RoundItems roundId={round.id} adapter={client} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add aid item" }));
    fill();
    save();
    await screen.findByText(/outcome unknown/);
    expect(screen.queryByRole("button", { name: "Save aid item" })).toBeNull();
    client.load.mockResolvedValue({ round, items: committed ? [item, nextItem] : [item] });
    fireEvent.click(screen.getByRole("button", { name: "Reload aid items" }));
    await screen.findByRole("button", { name: "Add aid item" });
    expect(!!screen.queryByText("Flour")).toBe(committed);
    expect(screen.queryByText(/success/i)).toBeNull();
    expect(mocks.invoke).toHaveBeenCalledOnce();
  },
);

it("keeps controls hidden through failed recovery and loss of authorization", async () => {
  const client = adapter();
  mocks.invoke.mockResolvedValueOnce({
    response: Response.json({}),
    data: { success: true, data: {} },
  });
  render(<RoundItems roundId={round.id} adapter={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Remove Rice" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
  await screen.findByText(/outcome unknown/);
  client.load.mockRejectedValueOnce(new DistributionReadError("request-failed"));
  fireEvent.click(screen.getByRole("button", { name: "Reload aid items" }));
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: /Remove Rice|Add aid item/ })).toBeNull();
  client.load.mockRejectedValueOnce(new DistributionReadError("forbidden"));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText(/does not have permission/);
  expect(screen.queryByRole("button", { name: /Remove Rice|Add aid item/ })).toBeNull();
  expect(mocks.invoke).toHaveBeenCalledOnce();
});

it.each(["forbidden", "unauthenticated"] as const)(
  "never renders item controls for %s readers",
  async (code) => {
    const client = adapter();
    client.load.mockRejectedValue(new DistributionReadError(code));
    render(<RoundItems roundId={round.id} adapter={client} />);
    await screen.findByRole("alert");
    expect(screen.queryByText("Rice")).toBeNull();
    expect(screen.queryByRole("button", { name: /Add aid item|Edit|Remove/ })).toBeNull();
  },
);

it("integrates alongside unchanged lifecycle controls, assignments and pickup history", async () => {
  vi.spyOn(aidItemReadAdapter, "load").mockResolvedValue({ round, items: [item] });
  vi.spyOn(distributionReadAdapter, "detail").mockResolvedValue(round);
  vi.spyOn(distributionReadAdapter, "assignments").mockResolvedValue({
    rows: [
      {
        id: "assignment",
        round_id: round.id,
        beneficiary_id: "household",
        assigned_at: "2026-12-01T09:00:00Z",
        beneficiary: {
          id: "household",
          family_name: "Historical household",
          status: "inactive",
          area: "North",
        },
        pickup: { id: "pickup", picked_up_at: "2026-12-02T10:00:00Z" },
      },
    ],
    page: 1,
    pageSize: 25,
    pageCount: 1,
    total: 1,
    pickupVisibility: "complete",
    pickupTotals: { completed: 1, pending: 0 },
  });
  render(<StoredDistributionDetails roundId={round.id} />);
  await screen.findByRole("button", { name: "Cancel round" });
  expect(screen.getByRole("button", { name: "Activate round" })).toBeVisible();
  const history = await screen.findByRole("list", { name: "Stored household assignments" });
  expect(within(history).getByText("Historical household")).toBeVisible();
  expect(within(history).getByText(/Collected/)).toBeVisible();
  expect(await screen.findByText("Rice")).toBeVisible();
  expect(screen.getByRole("link", { name: "Assign beneficiaries" })).toBeVisible();
  vi.mocked(aidItemReadAdapter.load).mockResolvedValue({ round, items: [nextItem] });
  mocks.invoke.mockResolvedValueOnce({
    data: { success: true, data: { round, item: nextItem } },
    response: Response.json({}),
    error: null,
  });
  fireEvent.click(screen.getByRole("button", { name: "Edit Rice" }));
  fill();
  save();
  await screen.findByText("Flour");
  const reloadedHistory = await screen.findByRole("list", { name: "Stored household assignments" });
  expect(within(reloadedHistory).getByText("Historical household")).toBeVisible();
  expect(within(reloadedHistory).getByText(/Collected/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Activate round" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Cancel round" })).toBeVisible();
  expect(distributionReadAdapter.assignments).toHaveBeenCalledTimes(1);
});

it("withholds mutation controls when a confirmed receipt cannot be followed by a stored read", async () => {
  const client = adapter();
  mocks.invoke.mockResolvedValueOnce({
    data: { success: true, data: { round, item: nextItem } },
    response: Response.json({}),
    error: null,
  });
  render(<RoundItems roundId={round.id} adapter={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Rice" }));
  client.load.mockRejectedValueOnce(new DistributionReadError("request-failed"));
  fill();
  save();
  await screen.findByRole("alert");
  expect(screen.queryByText("Flour")).toBeNull();
  expect(screen.queryByRole("button", { name: /Save aid item|Add aid item|Edit Rice/ })).toBeNull();
  expect(screen.queryByText(/success/i)).toBeNull();
  expect(mocks.invoke).toHaveBeenCalledOnce();
});
