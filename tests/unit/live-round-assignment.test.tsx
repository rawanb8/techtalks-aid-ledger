import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoundAssignmentTransport } from "../../src/features/distributions/round-assignment";
import {
  createAssignmentCandidateAdapter,
  parseCandidatePage,
  type AssignmentCandidate,
  type AssignmentCandidateAdapter,
} from "../../src/features/distributions/assignment-candidates";
import { DistributionSessionProvider } from "../../src/features/distributions/distribution-session";
import { LiveBeneficiaryAssignment } from "../../src/features/distributions/components/LiveBeneficiaryAssignment";
import {
  DEFAULT_BENEFICIARY_QUERY,
  indexBeneficiaries,
  queryBeneficiaries,
} from "../../src/features/distributions/beneficiary-query";
import type { AssignmentOutcome } from "../../src/features/distributions/assignment-submission";
import { subscribeDistributionRefresh } from "../../src/features/distributions/distribution-invalidation";

const router = vi.hoisted(() => ({ replace: vi.fn(), bfcacheId: "test-entry" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const roundId = "20000000-0000-4000-8000-000000000001";
const round = {
  id: roundId,
  name: "Winter aid",
  distribution_date: "2026-12-10",
  status: "active" as const,
};
const householdId = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const candidate = (n: number): AssignmentCandidate => ({
  id: householdId(n),
  family_name: `Synthetic ${String(n).padStart(3, "0")}`,
  area: "Test area",
  status: "active",
  created_at: "2026-12-01T10:00:00Z",
  pendingDuplicateReview: n === 2,
  assignedToRound: false,
  eligible: true,
});
const first = candidate(1);
const receipt = {
  round,
  added_count: 1,
  already_assigned_count: 0,
  rejected_count: 0,
  assignments: [
    {
      id: householdId(100),
      round_id: roundId,
      beneficiary_id: first.id,
      assigned_at: "2026-12-06T10:00:00Z",
    },
  ],
  stats: { assigned: 1, completed: 0, pending: 1 },
};
const page = {
  round,
  items: [first],
  stats: { assigned: 0, completed: 0, pending: 0 },
  total: 1,
  eligibleTotal: 1,
  page: 1,
  pageSize: 25,
  pageCount: 1,
  areas: ["Test area"],
};
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("accepts picker totals with an excluded historical membership", () => {
  const corrected = { ...page, stats: { assigned: 1, completed: 0, pending: 0 } };
  expect(parseCandidatePage(corrected, roundId)?.stats).toEqual(corrected.stats);
});

describe("live assignment transport and candidate boundary", () => {
  function setup() {
    const getSession = vi
      .fn()
      .mockResolvedValue({ data: { session: { access_token: "synthetic" } }, error: null });
    const invoke = vi.fn().mockResolvedValue({
      data: { success: true, data: receipt },
      error: null,
      response: { status: 200 },
    });
    const getClient = () =>
      ({ auth: { getSession }, functions: { invoke } }) as unknown as ReturnType<
        typeof import("../../src/lib/supabase/browser").getSupabaseBrowserClient
      >;
    return { getSession, invoke, submit: createRoundAssignmentTransport(getClient) };
  }
  it("uses the shared authenticated client, real UUIDs and validated receipt counts", async () => {
    const { submit, invoke } = setup();
    expect(await submit(roundId, [first.id, first.id])).toEqual({
      status: "confirmed",
      acceptedIds: [first.id],
      addedCount: 1,
      alreadyAssignedCount: 0,
    });
    expect(invoke).toHaveBeenCalledExactlyOnceWith("manage-round-assignment", {
      body: { action: "assign", round_id: roundId, beneficiary_ids: [first.id] },
    });
  });
  it("does not invoke for invalid input or expired session", async () => {
    const { submit, invoke, getSession } = setup();
    expect(await submit("demo-round", [first.id])).toMatchObject({ code: "INVALID_INPUT" });
    getSession.mockResolvedValue({ data: { session: null }, error: { status: 401 } });
    expect(await submit(roundId, [first.id])).toMatchObject({ code: "SIGN_IN_REQUIRED" });
    expect(invoke).not.toHaveBeenCalled();
  });
  it("treats 5xx, lost responses and invalid receipts as uncertain without retry", async () => {
    const { submit, invoke } = setup();
    invoke.mockRejectedValueOnce(new Error("Lost commit response"));
    expect(await submit(roundId, [first.id])).toEqual({ status: "unknown" });
    expect(invoke).toHaveBeenCalledTimes(1);
    invoke.mockResolvedValueOnce({
      data: null,
      error: {
        context: Response.json(
          { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "SQL secret" } },
          { status: 503 },
        ),
      },
    });
    expect(await submit(roundId, [first.id])).toEqual({ status: "unknown" });
    invoke.mockResolvedValueOnce({
      data: { success: true, data: { ...receipt, added_count: 100 } },
      error: null,
      response: { status: 200 },
    });
    expect(await submit(roundId, [first.id])).toEqual({ status: "unknown" });
  });
  it("sanitizes eligibility errors and refuses unrelated rejection details", async () => {
    const { submit, invoke } = setup();
    const error = (id: string) => ({
      data: null,
      error: {
        context: Response.json(
          {
            success: false,
            error: {
              code: "HOUSEHOLDS_NOT_ELIGIBLE",
              message: "SQL secret",
              details: {
                rejected: [{ beneficiary_id: id, reason: "household_inactive", phone: "secret" }],
              },
            },
          },
          { status: 409 },
        ),
      },
    });
    invoke.mockResolvedValueOnce(error(first.id));
    expect(await submit(roundId, [first.id])).toEqual({
      status: "rejected",
      code: "HOUSEHOLDS_NOT_ELIGIBLE",
      rejectedHouseholds: [{ beneficiaryId: first.id, reason: "household_inactive" }],
    });
    invoke.mockResolvedValueOnce(error(householdId(2)));
    expect(await submit(roundId, [first.id])).toEqual({ status: "unknown" });
  });
  it("copies only minimal candidate fields and validates authoritative totals", () => {
    expect(
      parseCandidatePage(
        { ...page, items: [{ ...first, phone: "secret", qr_token: "secret" }] },
        roundId,
      ),
    ).toEqual(page);
    expect(
      parseCandidatePage({ ...page, stats: { assigned: 1, completed: 1, pending: 1 } }, roundId),
    ).toBeNull();
    expect(
      parseCandidatePage({ ...page, items: [{ ...first, eligible: false }] }, roundId),
    ).toBeNull();
    expect(parseCandidatePage({ ...page, pageSize: 1000 }, roundId)).toBeNull();
    expect(parseCandidatePage(page, householdId(999))).toBeNull();
  });
  it("queries the RLS-bound read RPC with filters, explicit IDs and bounded pages", async () => {
    const abortSignal = vi.fn();
    const response = { data: page, error: null, status: 200 };
    const rpc = vi
      .fn()
      .mockImplementation(() => Object.assign(Promise.resolve(response), { abortSignal }));
    const getClient = () =>
      ({ rpc }) as unknown as ReturnType<
        typeof import("../../src/lib/supabase/browser").getSupabaseBrowserClient
      >;
    const adapter = createAssignmentCandidateAdapter(getClient);
    const controller = new AbortController();
    expect(
      await adapter.read(roundId, DEFAULT_BENEFICIARY_QUERY, 1, 25, [first.id], controller.signal),
    ).toEqual(page);
    expect(rpc).toHaveBeenCalledWith("distribution_assignment_candidates", {
      p_round_id: roundId,
      p_query: { ...DEFAULT_BENEFICIARY_QUERY, page: 1, pageSize: 25, selected_ids: [first.id] },
    });
    expect(abortSignal).toHaveBeenCalledWith(controller.signal);
  });
});

function setupUI(count = 30) {
  let records = Array.from({ length: count }, (_, index) => candidate(index + 1));
  let failRead = false;
  const adapter: AssignmentCandidateAdapter = {
    subscribeToSession: (callback) => {
      callback(true);
      return () => {};
    },
    read: vi.fn(async (_roundId, query, requestedPage, pageSize, selectedIds) => {
      if (failRead) throw new Error("Private service error");
      const assigned = new Set(
        records.filter((record) => record.assignedToRound).map((record) => record.id),
      );
      const matching = queryBeneficiaries(
        indexBeneficiaries(records),
        query,
        assigned,
        new Set(selectedIds),
      ) as AssignmentCandidate[];
      const pageCount = Math.max(1, Math.ceil(matching.length / pageSize)),
        page = Math.min(requestedPage, pageCount);
      return {
        round,
        stats: { assigned: assigned.size, completed: 0, pending: assigned.size },
        items: matching.slice((page - 1) * pageSize, page * pageSize) as AssignmentCandidate[],
        total: matching.length,
        eligibleTotal: matching.filter((record) => record.eligible).length,
        page,
        pageSize,
        pageCount,
        areas: ["Test area"],
      };
    }),
  };
  const submit = vi
    .fn<NonNullable<Parameters<typeof LiveBeneficiaryAssignment>[0]["submit"]>>()
    .mockImplementation(async (_roundId, ids) => ({
      status: "confirmed",
      acceptedIds: ids,
      addedCount: ids.length,
      alreadyAssignedCount: 0,
    }));
  render(
    <DistributionSessionProvider live>
      <LiveBeneficiaryAssignment roundId={roundId} adapter={adapter} submit={submit} />
    </DistributionSessionProvider>,
  );
  return {
    submit,
    adapter,
    markAssigned: (ids: readonly string[]) => {
      records = records.map((record) =>
        ids.includes(record.id) ? { ...record, assignedToRound: true, eligible: false } : record,
      );
    },
    failReads: () => {
      failRead = true;
    },
  };
}
const select = async (name: string) =>
  fireEvent.click(await screen.findByRole("checkbox", { name }, { timeout: 5000 }));
describe("live assignment workspace", () => {
  it("retains explicit selections across pages, keeps pending reviews eligible and navigates with authoritative invalidation", async () => {
    const { submit } = setupUI();
    const refreshed = vi.fn();
    const unsubscribe = subscribeDistributionRefresh(refreshed);
    await select("Synthetic 001");
    await select("Synthetic 002");
    expect(
      screen.getByText("Eligible. Pending duplicate review does not block this active household."),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await select("Synthetic 026");
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    expect(
      within(screen.getByRole("region", { name: "Selected household list" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(roundId, [
        householdId(1),
        householdId(2),
        householdId(26),
      ]),
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/distributions/${roundId}`));
    expect(refreshed).toHaveBeenCalled();
    unsubscribe();
  });
  it("disables duplicate submission while awaiting the backend", async () => {
    const { submit } = setupUI(1);
    let resolve!: (outcome: AssignmentOutcome) => void;
    submit.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await select("Synthetic 001");
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    expect(screen.getByRole("button", { name: "Submitting assignments..." })).toBeDisabled();
    expect(submit).toHaveBeenCalledOnce();
    await act(async () => resolve({ status: "rejected", code: "RATE_LIMITED" }));
    expect(await screen.findByRole("button", { name: "Retry assignments" })).toBeEnabled();
  });
  it.each(["FORBIDDEN", "HOUSEHOLDS_NOT_ELIGIBLE"] as const)(
    "retains selected records on a terminal %s response",
    async (code) => {
      const { submit } = setupUI(1);
      submit.mockResolvedValueOnce({
        status: "rejected",
        code,
        rejectedHouseholds:
          code === "HOUSEHOLDS_NOT_ELIGIBLE"
            ? [{ beneficiaryId: first.id, reason: "household_inactive" }]
            : undefined,
      });
      await select("Synthetic 001");
      fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
      fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
      expect(await screen.findByRole("alert")).toBeVisible();
      expect(screen.getByRole("button", { name: /^Remove Synthetic 001/ })).toBeEnabled();
      expect(router.replace).not.toHaveBeenCalled();
    },
  );
  it("never repeats an uncertain write and reconciles current membership before a new explicit confirmation", async () => {
    const { submit, markAssigned } = setupUI(2);
    submit.mockResolvedValueOnce({ status: "unknown" });
    await select("Synthetic 001");
    await select("Synthetic 002");
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    const reconcile = await screen.findByRole("button", { name: "Check stored assignments" });
    expect(screen.getByRole("button", { name: "Confirm assignments" })).toBeDisabled();
    expect(submit).toHaveBeenCalledOnce();
    markAssigned([first.id]);
    fireEvent.click(reconcile);
    await waitFor(() => expect(screen.getByText("1 households selected")).toBeVisible());
    expect(submit).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1]).toEqual([roundId, [householdId(2)]]);
  });
  it("keeps an uncertain write blocked when reconciliation reads fail", async () => {
    const { submit, failReads } = setupUI(1);
    submit.mockResolvedValueOnce({ status: "unknown" });
    await select("Synthetic 001");
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignments" }));
    const reconcile = await screen.findByRole("button", { name: "Check stored assignments" });
    failReads();
    fireEvent.click(reconcile);
    expect(await screen.findByText(/Stored assignments could not be checked/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm assignments" })).toBeDisabled();
    expect(submit).toHaveBeenCalledOnce();
  });
  it("selects all matching pages with authoritative counts and disables all-matching beyond 1,000", async () => {
    const view = setupUI(30);
    fireEvent.click(
      await screen.findByRole("button", { name: "Select all eligible matching results (30)" }),
    );
    await waitFor(() => expect(screen.getByText("30 households selected")).toBeVisible());
    expect(view.adapter.read).toHaveBeenCalledWith(
      roundId,
      expect.objectContaining({ eligibility: "eligible" }),
      1,
      100,
      [],
      expect.any(AbortSignal),
    );
    cleanup();
    setupUI(1001);
    expect(
      await screen.findByRole("button", { name: "Select all eligible matching results (1001)" }),
    ).toBeDisabled();
  });
});
