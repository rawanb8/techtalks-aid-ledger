import { describe, expect, it } from "vitest";
import {
  distributionReducer,
  emptyDraft,
  type DistributionSession,
} from "../../src/features/distributions/distribution-session";
import { MOCK_BENEFICIARIES } from "../../src/features/distributions/mock-beneficiaries";
import { MOCK_DISTRIBUTIONS } from "../../src/features/distributions/mock-data";

const initial = (): DistributionSession => ({
  rounds: MOCK_DISTRIBUTIONS,
  assignments: { byRound: {}, confirmation: null },
  draft: emptyDraft(),
  draftRevision: 0,
  notice: null,
});
const candidates = MOCK_BENEFICIARIES.slice(0, 5);
describe("distribution session transactions", () => {
  it("revalidates creation selections against current eligibility without losing the valid round", () => {
    const state = initial();
    state.draft = {
      fields: { name: "Revalidated plan", distribution_date: "2026-12-10" },
      selectedIds: candidates.slice(0, 3).map((record) => record.id),
    };
    const currentCandidates = candidates.map((record, index) =>
      index === 0 ? { ...record, status: "inactive" as const } : record,
    );
    const created = distributionReducer(state, {
      type: "create",
      id: "revalidated-round",
      candidates: currentCandidates,
    });
    expect(created.rounds[0]).toMatchObject({ id: "revalidated-round", completed: 0 });
    expect(created.assignments.byRound["revalidated-round"]).toEqual([
      candidates[1].id,
      candidates[2].id, // Active with pending duplicate review remains eligible.
    ]);
    expect(state.draft.selectedIds).toHaveLength(3);
    expect(created.draft).toEqual(emptyDraft());
  });

  it("commits valid round information and eligible unique assignments together, then rejects a repeated submit", () => {
    const state = initial();
    state.draft = {
      fields: { name: "  Food   plan  ", distribution_date: "2026-12-10" },
      selectedIds: [...candidates.map((record) => record.id), candidates[0].id, "forged"],
    };
    const created = distributionReducer(state, { type: "create", id: "new-round", candidates });
    expect(created.rounds[0]).toMatchObject({ name: "Food plan", status: "planned", completed: 0 });
    expect(created.assignments.byRound["new-round"]).toEqual(
      candidates.filter((record) => record.status === "active").map((record) => record.id),
    );
    expect(created.draft).toEqual(emptyDraft());
    expect(distributionReducer(created, { type: "create", id: "another-id", candidates })).toBe(
      created,
    );
    expect(state.rounds).toEqual(MOCK_DISTRIBUTIONS);
  });
  it("rejects invalid input and allows empty assignments, while discarding drafts preserves confirmed rounds", () => {
    const state = initial();
    expect(distributionReducer(state, { type: "create", id: "invalid", candidates })).toBe(state);
    state.draft.fields = { name: "Empty plan", distribution_date: "2026-12-10" };
    const created = distributionReducer(state, { type: "create", id: "empty", candidates });
    const discarded = distributionReducer(created, { type: "discard" });
    expect(discarded.rounds).toBe(created.rounds);
    expect(discarded.assignments).toBe(created.assignments);
    expect(discarded.draft).toEqual(emptyDraft());
  });
});
