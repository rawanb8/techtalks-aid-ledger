import { AuthSessionMissingError, createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAidItemReadAdapter,
  mutateAidItem,
  validateAidItem,
} from "../../src/features/distributions/aid-items";
const mocks = vi.hoisted(() => ({ user: vi.fn(), invoke: vi.fn() }));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({
    auth: { getSession: mocks.user },
    functions: { invoke: mocks.invoke },
  }),
}));
const round = {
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
const create = {
  action: "create_item",
  round_id: round.id,
  item_name: " Rice ",
  quantity_per_family: 2,
};
const update = { ...create, action: "update_item", item_id: item.id };
const remove = { action: "delete_item", round_id: round.id, item_id: item.id };
const json = (data: unknown, status = 200, count?: number) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(count !== undefined ? { "content-range": `0-99/${count}` } : {}),
    },
  });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ data: { session: { access_token: "synthetic" } }, error: null });
});
function reads(role = "coordinator") {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = createClient("https://example.test", "public-key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  vi.spyOn(client.auth, "getUser").mockResolvedValue({
    data: { user: { id: "staff" } },
    error: null,
  } as Awaited<ReturnType<typeof client.auth.getUser>>);
  fetch.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/users")) return json({ id: "staff", role });
    if (path.endsWith("/round_items")) return json([item], 200, 1);
    return json([round]);
  });
  return {
    fetch,
    client,
    adapter: createAidItemReadAdapter(() => client),
    signal: new AbortController().signal,
  };
}
describe("authorized persisted item reads", () => {
  it("starts items while the independent round read is still pending", async () => {
    const { adapter, fetch, signal } = reads();
    const roundRead = Promise.withResolvers<Response>();
    const read = fetch.getMockImplementation()!;
    fetch.mockImplementation((...args) =>
      new URL(String(args[0])).pathname.endsWith("/distribution_rounds")
        ? roundRead.promise
        : read(...args),
    );
    const snapshot = adapter.load(round.id, signal);
    await vi.waitFor(() =>
      expect(fetch.mock.calls.some(([url]) => String(url).includes("/round_items"))).toBe(true),
    );
    roundRead.resolve(json([round]));
    expect(await snapshot).toEqual({ round, items: [item] });
  });
  it("reads only selected round items with stable paging and fresh round status", async () => {
    const { adapter, fetch, signal } = reads();
    expect(await adapter.load(round.id.toUpperCase(), signal)).toEqual({ round, items: [item] });
    const call = fetch.mock.calls.find(([url]) =>
      new URL(String(url)).pathname.endsWith("/round_items"),
    )!;
    const url = new URL(String(call[0]));
    expect(url.pathname).toBe("/rest/v1/round_items");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      select: "id,round_id,item_name,quantity_per_family",
      round_id: `eq.${round.id}`,
      order: "item_name.asc,id.asc",
      offset: "0",
      limit: "100",
    });
    expect(new Headers(call[1]?.headers).get("prefer")).toContain("count=exact");
  });
  it.each(["volunteer", "unknown"])("denies %s before item disclosure", async (role) => {
    const { adapter, fetch, signal } = reads(role);
    await expect(adapter.load(round.id, signal)).rejects.toMatchObject({ code: "forbidden" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("denies guests, invalid identifiers and aborted reads before querying items", async () => {
    const { adapter, fetch, signal, client } = reads();
    await expect(adapter.load("invalid", signal)).rejects.toMatchObject({
      code: "invalid-round-id",
    });
    vi.mocked(client.auth.getUser).mockResolvedValueOnce({
      data: { user: null },
      error: new AuthSessionMissingError(),
    });
    await expect(adapter.load(round.id, signal)).rejects.toMatchObject({ code: "forbidden" });
    const controller = new AbortController();
    controller.abort();
    await expect(adapter.load(round.id, controller.signal)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("withholds a snapshot if authorization changes during a read", async () => {
    const { adapter, fetch, signal } = reads();
    fetch
      .mockResolvedValueOnce(json({ id: "staff", role: "coordinator" }))
      .mockResolvedValueOnce(json([round]))
      .mockResolvedValueOnce(json([item], 200, 1))
      .mockResolvedValueOnce(json({ id: "staff", role: "volunteer" }));
    await expect(adapter.load(round.id, signal)).rejects.toMatchObject({ code: "forbidden" });
  });
  it("reads beyond the first server page", async () => {
    const { adapter, fetch, signal } = reads();
    const items = Array.from({ length: 100 }, (_, index) => ({
      ...item,
      id: `30000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      item_name: `Item ${index}`,
    }));
    fetch
      .mockResolvedValueOnce(json({ id: "staff", role: "coordinator" }))
      .mockResolvedValueOnce(json([round]))
      .mockResolvedValueOnce(json(items, 200, 101))
      .mockResolvedValueOnce(json([item], 200, 101));
    expect((await adapter.load(round.id, signal))?.items).toHaveLength(101);
    expect(
      fetch.mock.calls.some(([url]) => new URL(String(url)).searchParams.get("offset") === "100"),
    ).toBe(true);
  });
  it.each([
    json(null),
    json([item]),
    json([{ ...item, round_id: "wrong" }], 200, 1),
    json({ code: "denied" }, 403),
  ])("fails closed on incomplete, malformed or failed item reads (%#)", async (response) => {
    const { adapter, fetch, signal } = reads();
    fetch
      .mockResolvedValueOnce(json({ id: "staff", role: "coordinator" }))
      .mockResolvedValueOnce(json([round]))
      .mockResolvedValueOnce(response);
    await expect(adapter.load(round.id, signal)).rejects.toMatchObject({ code: "request-failed" });
  });
});
describe("item validation matches existing contract", () => {
  it.each(["", "  ", "x".repeat(101), "Rice\nbox", "Rice\t"])("rejects invalid name %j", (name) => {
    expect(validateAidItem(name, "2", []).errors.name).toBeTruthy();
  });
  it.each(["", "0", "-1", "1.5", "2147483648", "1e3", "abc"])(
    "rejects invalid quantity %j",
    (quantity) => {
      expect(validateAidItem("Rice", quantity, []).errors.quantity).toBeTruthy();
    },
  );
  it("normalizes ASCII padding and checks duplicates with existing case-sensitive semantics", () => {
    expect(validateAidItem(" Rice ", "2", [item]).errors.name).toMatch(/already exists/);
    expect(validateAidItem(" Rice ", "2147483647", [item], item.id)).toMatchObject({
      name: "Rice",
      quantity: 2147483647,
      errors: {},
    });
    expect(validateAidItem("rice", "1", [item]).errors).toEqual({});
    expect(validateAidItem("\u{1f35a}".repeat(100), "1", []).errors).toEqual({});
  });
});
describe("protected item writes", () => {
  it.each([create, update, remove])(
    "uses POST and validates the matching %s receipt",
    async (input) => {
      const data =
        input.action === "delete_item" ? { round, removed_item_id: item.id } : { round, item };
      mocks.invoke.mockResolvedValueOnce({
        data: { success: true, data },
        response: json({}),
        error: null,
      });
      expect(await mutateAidItem(input)).toEqual({ outcome: "confirmed" });
      expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith("manage-distribution-round", {
        method: "POST",
        timeout: 15_000,
        body: { ...input, ...(input.action === "delete_item" ? {} : { item_name: "Rice" }) },
      });
    },
  );
  it("rejects bad input and expired sessions before mutation", async () => {
    expect(await mutateAidItem({ ...create, quantity_per_family: 1.5 })).toEqual({
      outcome: "rejected",
      code: "INVALID_INPUT",
    });
    expect(
      await mutateAidItem({ action: "transition", round_id: round.id, status: "active" }),
    ).toEqual({ outcome: "rejected", code: "INVALID_INPUT" });
    mocks.user.mockResolvedValueOnce({ data: { session: null }, error: null });
    expect(await mutateAidItem(create)).toEqual({ outcome: "rejected", code: "SIGN_IN_REQUIRED" });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it.each([
    [409, "ITEM_ALREADY_EXISTS"],
    [409, "ROUND_ITEMS_LOCKED"],
    [404, "ITEM_NOT_FOUND"],
    [403, "FORBIDDEN"],
    [429, "RATE_LIMITED"],
  ])("maps only validated server rejection %s %s", async (status, code) => {
    mocks.invoke.mockResolvedValueOnce({
      error: {
        context: json({ success: false, error: { code, message: "untrusted" } }, Number(status)),
      },
    });
    expect(await mutateAidItem(create)).toEqual({ outcome: "rejected", code });
  });
  it.each([
    null,
    { round: { ...round, status: "active" }, item },
    { round, item: { ...item, id: "invalid" } },
    { round, item: { ...item, quantity_per_family: 3 } },
  ])("withholds malformed or mismatched receipts (%#)", async (data) => {
    mocks.invoke.mockResolvedValueOnce({ data: { success: true, data }, response: json({}) });
    expect(await mutateAidItem(create)).toEqual({ outcome: "unknown" });
  });
  it("never replays timeouts, server errors or malformed failures", async () => {
    mocks.invoke.mockRejectedValueOnce(new Error("timeout"));
    expect(await mutateAidItem(create)).toEqual({ outcome: "unknown" });
    mocks.invoke.mockResolvedValueOnce({
      error: { context: json({ success: false, error: { code: "INTERNAL" } }, 500) },
    });
    expect(await mutateAidItem(update)).toEqual({ outcome: "unknown" });
    mocks.invoke.mockResolvedValueOnce({
      error: { context: json({ success: false, error: { code: "unknown" } }, 409) },
    });
    expect(await mutateAidItem(remove)).toEqual({ outcome: "unknown" });
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
  });
});
