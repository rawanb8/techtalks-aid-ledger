import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { createDistributionReadAdapter } from "../../src/features/distributions/distribution-read";

const round = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Winter aid",
  distribution_date: "2026-12-10",
  status: "planned",
};

function response(body: unknown, status = 200, range?: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...(range && { "content-range": range }) },
  });
}

function setup() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = createClient("https://example.test", "public-key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adapter = createDistributionReadAdapter(() => client);
  const getUser = vi.spyOn(client.auth, "getUser");

  getUser.mockResolvedValue({
    data: { user: null },
    error: new Error("No authenticated user"),
  } as Awaited<ReturnType<typeof client.auth.getUser>>);
  function request(index = 0) {
    const [url, init] = fetch.mock.calls[index];
    return { url: new URL(String(url)), headers: new Headers(init?.headers) };
  }
  return { adapter, fetch, request, client, getUser };
}

describe("distribution read adapter", () => {
  it("queries list search literally with an allowlisted filter, stable sort and exact count", async () => {
    const { adapter, fetch, request } = setup();
    fetch.mockResolvedValueOnce(response([round], 206, "15-15/16"));

    await expect(
      adapter.list({ search: "  Aid (*_%). &  ", status: "planned", sort: "name-asc", page: 2 }),
    ).resolves.toEqual({ rows: [round], total: 16, page: 2, pageCount: 2, pageSize: 15 });

    const { url, headers } = request();
    expect(url.pathname).toBe("/rest/v1/distribution_rounds");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      select: "id,name,distribution_date,status",
      name: "imatch.Aid \\(\\*_%\\)\\. &",
      status: "eq.planned",
      order: "name.asc,id.asc",
      offset: "15",
      limit: "15",
    });
    expect(headers.get("prefer")).toContain("count=exact");
  });

  it.each([
    ["date-asc", "distribution_date.asc,id.asc"],
    ["date-desc", "distribution_date.desc,id.asc"],
  ] as const)("supports %s, omits the all filter and resets invalid pages", async (sort, order) => {
    const { adapter, fetch, request } = setup();
    fetch.mockResolvedValueOnce(response([], 200, "*/0"));
    await expect(adapter.list({ sort, status: "all", page: -4 })).resolves.toEqual({
      rows: [],
      total: 0,
      page: 1,
      pageCount: 1,
      pageSize: 15,
    });
    expect(request().url.searchParams.get("order")).toBe(order);
    expect(request().url.searchParams.get("offset")).toBe("0");
    expect(request().url.searchParams.has("status")).toBe(false);
  });

  it("recovers from a rejected offset and loads the last filtered page", async () => {
    const { adapter, fetch, request } = setup();
    fetch
      .mockResolvedValueOnce(response({ code: "PGRST103" }, 416))
      .mockResolvedValueOnce(response([round], 206, "0-14/31"))
      .mockResolvedValueOnce(response([round], 206, "30-30/31"));

    await expect(adapter.list({ page: 9, status: "completed" })).resolves.toMatchObject({
      rows: [round],
      page: 3,
      pageCount: 3,
      total: 31,
    });
    expect([0, 1, 2].map((index) => request(index).url.searchParams.get("offset"))).toEqual([
      "120",
      "0",
      "30",
    ]);
    expect([0, 1, 2].map((index) => request(index).url.searchParams.get("status"))).toEqual([
      "eq.completed",
      "eq.completed",
      "eq.completed",
    ]);
  });

  it("treats a missing exact count as an error even when rows are returned", async () => {
    const { adapter, fetch } = setup();
    fetch.mockResolvedValueOnce(response([round]));
    await expect(adapter.list({})).rejects.toMatchObject({ code: "request-failed" });
  });

  it("returns detail or null for a missing or RLS-hidden round", async () => {
    const { adapter, fetch, request } = setup();
    fetch.mockResolvedValueOnce(response([round])).mockResolvedValueOnce(response([]));

    await expect(adapter.detail(round.id)).resolves.toEqual(round);
    expect(Object.fromEntries(request().url.searchParams)).toEqual({
      select: "id,name,distribution_date,status",
      id: "eq." + round.id,
    });
    await expect(adapter.detail(round.id)).resolves.toBeNull();
  });

  it("rejects invalid UUIDs before querying detail or assignments", async () => {
    const { adapter, fetch } = setup();
    await expect(adapter.detail("demo-round-1")).rejects.toMatchObject({
      code: "invalid-round-id",
    });
    await expect(adapter.assignments("invalid", {})).rejects.toMatchObject({
      code: "invalid-round-id",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads historical assignments and visible pickups without filtering by eligibility", async () => {
    const { adapter, fetch, request } = setup();
    const assignment = {
      id: "40000000-0000-4000-8000-000000000001",
      round_id: round.id,
      beneficiary_id: "20000000-0000-4000-8000-000000000001",
      assigned_at: "2026-11-29T10:01:00Z",
      beneficiary: {
        id: "20000000-0000-4000-8000-000000000001",
        family_name: "Example",
        area: "North",
        status: "inactive",
      },
      pickup: { id: "50000000-0000-4000-8000-000000000001", picked_up_at: "2026-12-10T10:00:00Z" },
    };
    fetch.mockResolvedValueOnce(response([assignment], 206, "100-100/101"));
    await expect(adapter.assignments(round.id, { page: 2, pageSize: 300 })).resolves.toEqual({
      rows: [assignment],
      page: 2,
      total: 101,
      pageSize: 100,
      pageCount: 2,
    });
    const { url, headers } = request();
    expect(url.pathname).toBe("/rest/v1/round_beneficiaries");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      round_id: "eq." + round.id,
      select:
        "id,round_id,beneficiary_id,assigned_at,beneficiary:beneficiaries(id,family_name,area,status),pickup:pickups(id,picked_up_at)",
      order: "assigned_at.asc,id.asc",
      offset: "100",
      limit: "100",
    });
    expect(headers.get("prefer")).toContain("count=exact");
  });

  it("distinguishes a permission failure from a missing round and hides diagnostics", async () => {
    const { adapter, fetch } = setup();
    fetch.mockResolvedValueOnce(
      response({ code: "42501", message: "private SQL diagnostic" }, 403),
    );
    await expect(adapter.detail(round.id)).rejects.toMatchObject({
      code: "forbidden",
      message: "Your account does not have permission to view this distribution data.",
    });
  });

  it("returns whole-round pickup totals for a coordinator", async () => {
    const { adapter, fetch, getUser, request } = setup();

    const userId = "30000000-0000-4000-8000-000000000001";

    getUser.mockResolvedValue({
      data: { user: { id: userId } },
      error: null,
    } as Awaited<ReturnType<typeof getUser>>);

    fetch
      .mockResolvedValueOnce(response([], 206, "*/100"))
      .mockResolvedValueOnce(response([{ id: userId, role: "coordinator" }]))
      .mockResolvedValueOnce(response({ assigned: 100, completed: 65, pending: 30 }))
      .mockResolvedValueOnce(response([{ id: userId, role: "coordinator" }]));

    const result = await adapter.assignments(round.id, {});

    expect(result.total).toBe(100);
    expect(request(2).url.pathname).toBe("/rest/v1/rpc/distribution_round_stats");
    expect(result.pickupVisibility).toBe("complete");
    expect(result.pickupTotals).toEqual({
      completed: 65,
      pending: 30,
    });
  });

  it("does not calculate pickup totals for volunteers", async () => {
    const { adapter, fetch, getUser } = setup();

    const userId = "30000000-0000-4000-8000-000000000001";

    getUser.mockResolvedValue({
      data: { user: { id: userId } },
      error: null,
    } as Awaited<ReturnType<typeof getUser>>);

    fetch
      .mockResolvedValueOnce(response([], 206, "*/100"))
      .mockResolvedValueOnce(response([{ id: userId, role: "volunteer" }]));

    const result = await adapter.assignments(round.id, {});

    expect(result.total).toBe(100);
    expect(result.pickupTotals).toBeUndefined();
    expect(result.pickupVisibility).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("withholds pickup totals when the count request fails", async () => {
    const { adapter, fetch, getUser } = setup();

    const userId = "30000000-0000-4000-8000-000000000001";

    getUser.mockResolvedValue({
      data: { user: { id: userId } },
      error: null,
    } as Awaited<ReturnType<typeof getUser>>);

    fetch
      .mockResolvedValueOnce(response([], 206, "*/100"))
      .mockResolvedValueOnce(response([{ id: userId, role: "coordinator" }]))
      .mockResolvedValueOnce(response({ code: "42501" }, 403));

    const result = await adapter.assignments(round.id, {});

    expect(result.total).toBe(100);
    expect(result.pickupTotals).toBeUndefined();
    expect(result.pickupVisibility).toBeUndefined();
  });

  it.each([
    { assigned: 99, completed: 65, pending: 30 },
    { assigned: 100, completed: 65, pending: -1 },
    { assigned: 100, completed: 65, pending: 36 },
    { assigned: 100, completed: 65 },
  ])("withholds malformed or mismatched RPC totals (%j)", async (stats) => {
    const { adapter, fetch, getUser } = setup();
    const userId = "30000000-0000-4000-8000-000000000001";
    getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null } as Awaited<
      ReturnType<typeof getUser>
    >);
    fetch
      .mockResolvedValueOnce(response([], 206, "*/100"))
      .mockResolvedValueOnce(response([{ id: userId, role: "coordinator" }]))
      .mockResolvedValueOnce(response(stats));
    const result = await adapter.assignments(round.id, {});
    expect(result.pickupTotals).toBeUndefined();
    expect(result.pickupVisibility).toBeUndefined();
  });

  it("withholds inconsistent pickup totals", async () => {
    const { adapter, fetch, getUser } = setup();

    const userId = "30000000-0000-4000-8000-000000000001";

    getUser.mockResolvedValue({
      data: { user: { id: userId } },
      error: null,
    } as Awaited<ReturnType<typeof getUser>>);

    fetch
      .mockResolvedValueOnce(response([], 206, "*/100"))
      .mockResolvedValueOnce(response([{ id: userId, role: "coordinator" }]))
      .mockResolvedValueOnce(response({ assigned: 100, completed: 120, pending: 0 }));

    const result = await adapter.assignments(round.id, {});

    expect(result.pickupTotals).toBeUndefined();
    expect(result.pickupVisibility).toBeUndefined();
  });
});
