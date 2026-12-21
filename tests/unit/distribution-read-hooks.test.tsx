import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DistributionReadAdapter } from "../../src/features/distributions/distribution-read";
import type { DistributionRound } from "../../src/features/distributions/types";
import {
  useDistributionDetails,
  useDistributions,
  useRoundBeneficiaries,
  useDistributionRead,
} from "../../src/features/distributions/use-distribution-reads";
import {
  refreshAidItemReads,
  refreshDistributionReads,
} from "../../src/features/distributions/distribution-invalidation";

const round: DistributionRound = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Winter aid",
  distribution_date: "2026-12-10",
  status: "planned",
};
const otherRound = { ...round, name: "New result" };
const empty = { rows: [], total: 0, page: 1, pageCount: 1, pageSize: 15 };
const page = (record: DistributionRound) => ({ ...empty, rows: [record], total: 1 });

function setup(authenticated = true) {
  let notify: (authenticated: boolean) => void = () => {};
  const unsubscribe = vi.fn();
  const adapter = {
    subscribeToSession: vi.fn((listener: typeof notify) => {
      notify = listener;
      listener(authenticated);
      return unsubscribe;
    }),
    list: vi.fn<DistributionReadAdapter["list"]>(),
    detail: vi.fn<DistributionReadAdapter["detail"]>(),
    assignments: vi.fn<DistributionReadAdapter["assignments"]>(),
  } satisfies DistributionReadAdapter;
  return { adapter, unsubscribe, changeSession: (signedIn: boolean) => notify(signedIn) };
}

describe("distribution read hooks", () => {
  it("refreshes item snapshots without refetching or hiding unrelated round data", async () => {
    const { adapter } = setup();
    adapter.list.mockResolvedValue(page(round));
    const loadItems = vi.fn(async () => ({ status: "success" as const, data: ["Rice"] }));
    const { result } = renderHook(() => ({
      rounds: useDistributions({}, adapter),
      items: useDistributionRead(adapter, loadItems, "items"),
    }));
    await waitFor(() => expect(result.current.items.status).toBe("success"));
    await waitFor(() => expect(result.current.rounds.status).toBe("success"));
    act(() => refreshAidItemReads());
    expect(result.current.rounds.status).toBe("success");
    await waitFor(() => expect(loadItems).toHaveBeenCalledTimes(2));
    expect(adapter.list).toHaveBeenCalledTimes(1);
    act(() => refreshDistributionReads());
    await waitFor(() => expect(adapter.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(loadItems).toHaveBeenCalledTimes(3));
    act(() => adapter.subscribeToSession.mock.calls.forEach(([notify]) => notify(false)));
    expect(result.current.items.status).toBe("error");
    expect(result.current.rounds.status).toBe("error");
  });
  it("shows an explicit empty page and refreshes through the same adapter", async () => {
    const { adapter } = setup();
    adapter.list.mockResolvedValueOnce(empty).mockResolvedValueOnce(page(round));
    const { result } = renderHook(() => useDistributions({}, adapter));

    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current).toMatchObject({ status: "empty", data: empty }));
    act(() => result.current.refresh());
    await waitFor(() =>
      expect(result.current).toMatchObject({ status: "success", data: page(round) }),
    );
  });

  it("shows detail as unavailable only when the read succeeds without a record", async () => {
    const { adapter } = setup();
    adapter.detail.mockResolvedValueOnce(null).mockResolvedValueOnce(round);
    const { result } = renderHook(() => useDistributionDetails(round.id, adapter));
    await waitFor(() => expect(result.current.status).toBe("not-found"));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current).toMatchObject({ status: "success", data: round }));
  });

  it("passes assignment paging to the adapter and reports the exact empty page", async () => {
    const { adapter } = setup();
    adapter.assignments.mockResolvedValueOnce({ ...empty, pageSize: 25 });
    const { result } = renderHook(() => useRoundBeneficiaries(round.id, { page: 3 }, adapter));
    await waitFor(() =>
      expect(result.current).toMatchObject({ status: "empty", data: { total: 0 } }),
    );
    expect(adapter.assignments).toHaveBeenCalledWith(
      round.id,
      { page: 3 },
      expect.any(AbortSignal),
    );
  });

  it("sanitizes rejected requests, supplies no fallback data and retries the same query", async () => {
    const { adapter } = setup();
    adapter.list.mockRejectedValueOnce(new TypeError("network failure with private details"));
    adapter.list.mockResolvedValueOnce(page(round));
    const { result } = renderHook(() => useDistributions({ status: "planned" }, adapter));
    await waitFor(() =>
      expect(result.current).toMatchObject({
        status: "error",
        error: {
          code: "request-failed",
          message: "Distribution data could not be loaded. Try again.",
        },
      }),
    );
    expect(result.current).not.toHaveProperty("data");

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(adapter.list).toHaveBeenCalledTimes(2);
    expect(adapter.list.mock.calls.map(([query]) => query)).toEqual([
      { status: "planned" },
      { status: "planned" },
    ]);
  });

  it("aborts an outdated query and drops its late response even if the adapter ignores abort", async () => {
    const { adapter } = setup();
    const older = Promise.withResolvers<ReturnType<typeof page>>();
    adapter.list.mockReturnValueOnce(older.promise).mockResolvedValueOnce(page(otherRound));
    const { result, rerender } = renderHook(({ search }) => useDistributions({ search }, adapter), {
      initialProps: { search: "older" },
    });

    rerender({ search: "newer" });
    expect(adapter.list.mock.calls[0][1]?.aborted).toBe(true);
    await waitFor(() => expect(result.current).toMatchObject({ data: page(otherRound) }));
    await act(async () => older.resolve(page(round)));
    expect(result.current).toMatchObject({ data: page(otherRound) });
  });

  it("hides authorized data when the session changes and ignores an old response after sign-out", async () => {
    const { adapter, changeSession, unsubscribe } = setup(false);
    const pending = Promise.withResolvers<ReturnType<typeof page>>();
    adapter.list
      .mockResolvedValueOnce(page(round))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(page(otherRound));
    const { result, unmount } = renderHook(() => useDistributions({}, adapter));

    expect(result.current).toMatchObject({ status: "error", error: { code: "unauthenticated" } });
    expect(adapter.list).not.toHaveBeenCalled();
    act(() => changeSession(true));
    await waitFor(() => expect(result.current).toMatchObject({ data: page(round) }));

    act(() => changeSession(true));
    expect(result.current.status).toBe("loading");
    expect(result.current).not.toHaveProperty("data");
    act(() => changeSession(false));
    expect(adapter.list.mock.calls[1][1]?.aborted).toBe(true);
    await act(async () => pending.resolve(page(round)));
    expect(result.current).toMatchObject({ status: "error", error: { code: "unauthenticated" } });

    act(() => changeSession(true));
    await waitFor(() => expect(result.current).toMatchObject({ data: page(otherRound) }));
    unmount();
    expect(adapter.list.mock.calls[2][1]?.aborted).toBe(true);
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
