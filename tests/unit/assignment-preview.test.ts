import { describe, expect, it } from "vitest";

import {
  confirmPreviewAssignments,
  locallyAssignedIds,
  type AssignmentPreviewState,
} from "../../src/features/distributions/assignment-preview";
import { MOCK_BENEFICIARIES } from "../../src/features/distributions/mock-beneficiaries";
import { MOCK_DISTRIBUTIONS } from "../../src/features/distributions/mock-data";

const emptyState: AssignmentPreviewState = { byRound: {}, confirmation: null };
const smallPool = MOCK_BENEFICIARIES.slice(0, 5);
const requestedIds = smallPool.map((candidate) => candidate.id);

describe("assignment confirmation defenses", () => {
  it.each(["completed", "cancelled"] as const)("rejects confirmation for a %s round", (status) => {
    expect(
      confirmPreviewAssignments(emptyState, { ...MOCK_DISTRIBUTIONS[0], status }, requestedIds),
    ).toBe(emptyState);
  });

  it("rejects unknown and ineligible IDs, deduplicates submissions, and checks current assignments", () => {
    const round = MOCK_DISTRIBUTIONS[1];
    const next = confirmPreviewAssignments(emptyState, round, [
      ...requestedIds,
      ...requestedIds,
      "unknown",
    ]);
    expect(locallyAssignedIds(next, round.id)).toEqual(requestedIds.slice(0, 3));
    expect(next.confirmation).toEqual({ count: 3, sequence: 1 });
    expect(emptyState.byRound).toEqual({});
    expect(confirmPreviewAssignments(next, round, requestedIds)).toBe(next);
    expect(confirmPreviewAssignments(next, round, [])).toBe(next);
    expect(
      confirmPreviewAssignments(emptyState, round, ["unknown", ...requestedIds.slice(3)]),
    ).toBe(emptyState);
    expect(round).toEqual(MOCK_DISTRIBUTIONS[1]);
  });

  it("keeps per-round state independent, including IDs matching object properties", () => {
    const first = confirmPreviewAssignments(emptyState, MOCK_DISTRIBUTIONS[0], [requestedIds[0]]);
    const second = confirmPreviewAssignments(first, { ...MOCK_DISTRIBUTIONS[0], id: "__proto__" }, [
      requestedIds[0],
    ]);
    expect(locallyAssignedIds(second, MOCK_DISTRIBUTIONS[0].id)).toEqual([requestedIds[0]]);
    expect(locallyAssignedIds(second, "__proto__")).toEqual([requestedIds[0]]);
    expect(locallyAssignedIds(second, "constructor")).toEqual([]);
    expect(second.confirmation).toEqual({ count: 1, sequence: 2 });
  });

  it("rechecks seeded memberships, injected eligibility and duplicate IDs at confirmation", () => {
    const round = MOCK_DISTRIBUTIONS[1];
    const assignedId = round.assignedBeneficiaryIds![0];
    const next = confirmPreviewAssignments(emptyState, round, [
      assignedId,
      requestedIds[0],
      requestedIds[0],
    ]);
    expect(locallyAssignedIds(next, round.id)).toEqual([requestedIds[0]]);
    expect(next.confirmation?.count).toBe(1);
    expect(
      confirmPreviewAssignments(
        emptyState,
        round,
        [requestedIds[0]],
        [{ ...smallPool[0], status: "inactive" }],
      ),
    ).toBe(emptyState);
    expect(
      confirmPreviewAssignments(emptyState, round, [requestedIds[0]], [smallPool[0], smallPool[0]])
        .confirmation?.count,
    ).toBe(1);
  });
});
