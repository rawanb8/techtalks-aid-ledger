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
