import { MOCK_BENEFICIARIES } from "./mock-beneficiaries";
import type { DemoBeneficiary, DistributionRoundPreview, DistributionStatus } from "./types";

export function canAssignBeneficiaries(status: DistributionStatus): boolean {
  return status === "planned" || status === "active";
}

export function assignmentUnavailableReason(
  candidate: DemoBeneficiary,
  assignedIds: ReadonlySet<string>,
): string | undefined {
  if (assignedIds.has(candidate.id)) return "Already assigned to this round.";
  if (candidate.status === "inactive") return "Inactive households cannot be assigned.";
  if (candidate.status === "duplicate") return "Confirmed duplicate households cannot be assigned.";
  return undefined;
}

export interface AssignmentPreviewState {
  byRound: Record<string, string[]>;
  confirmation: { count: number; sequence: number } | null;
}

export function locallyAssignedIds(state: AssignmentPreviewState, roundId: string): string[] {
  return Object.hasOwn(state.byRound, roundId) ? state.byRound[roundId] : [];
}

/** Revalidate against current local state, including repeated or forged submissions. */
export function confirmPreviewAssignments(
  state: AssignmentPreviewState,
  round: DistributionRoundPreview,
  requestedIds: readonly string[],
  candidates: readonly DemoBeneficiary[] = MOCK_BENEFICIARIES,
): AssignmentPreviewState {
  if (!canAssignBeneficiaries(round.status)) return state;
  const existingIds = locallyAssignedIds(state, round.id);
  const assignedIds = new Set([...(round.assignedBeneficiaryIds ?? []), ...existingIds]);
  const requested = new Set(requestedIds);
  const additions = [...new Map(candidates.map((candidate) => [candidate.id, candidate])).values()]
    .filter(
      (candidate) =>
        requested.has(candidate.id) && !assignmentUnavailableReason(candidate, assignedIds),
    )
    .map((candidate) => candidate.id);
  const uniqueAdditions = [...new Set(additions)];
  if (uniqueAdditions.length === 0) return state;

  return {
    byRound: { ...state.byRound, [round.id]: [...existingIds, ...uniqueAdditions] },
    confirmation: {
      count: uniqueAdditions.length,
      sequence: (state.confirmation?.sequence ?? 0) + 1,
    },
  };
}
