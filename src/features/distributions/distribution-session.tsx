"use client";

import { createContext, useContext, useMemo, useReducer, useState, type ReactNode } from "react";
import { CreationController } from "./create-distribution";
import {
  confirmPreviewAssignments,
  locallyAssignedIds,
  type AssignmentPreviewState,
} from "./assignment-preview";
import { validateDistribution, type DistributionFields } from "./distribution-validation";
import { MOCK_BENEFICIARIES } from "./mock-beneficiaries";
import { MOCK_DISTRIBUTIONS } from "./mock-data";
import type { DemoBeneficiary, DistributionRoundPreview } from "./types";

export interface DistributionDraft {
  fields: DistributionFields;
  selectedIds: readonly string[];
}
export const emptyDraft = (): DistributionDraft => ({
  fields: { name: "", distribution_date: "" },
  selectedIds: [],
});
export interface DistributionSession {
  rounds: readonly DistributionRoundPreview[];
  assignments: AssignmentPreviewState;
  draft: DistributionDraft;
  draftRevision: number;
  notice: string | null;
}
export type DistributionAction =
  | { type: "draft"; draft: DistributionDraft }
  | { type: "discard" }
  | { type: "creation-confirmed"; name: string; replayed: boolean }
  | { type: "assignment-confirmed"; added: number; alreadyAssigned: number }
  | { type: "create"; id: string; candidates: readonly DemoBeneficiary[] }
  | { type: "assign"; roundId: string; ids: string[]; candidates: readonly DemoBeneficiary[] }
  | { type: "dismiss" };

/** Session data is independent of route/page lifetimes. No browser storage or backend writes. */
export function distributionReducer(
  state: DistributionSession,
  action: DistributionAction,
): DistributionSession {
  switch (action.type) {
    case "draft":
      return { ...state, draft: action.draft };
    case "discard":
      return {
        ...state,
        draft: emptyDraft(),
        draftRevision: state.draftRevision + 1,
        notice: null,
      };
    case "creation-confirmed":
      return {
        ...state,
        draft: emptyDraft(),
        draftRevision: state.draftRevision + 1,
        notice: action.replayed
          ? `Earlier creation of “${action.name}” confirmed. Current records are being refreshed.`
          : `Round “${action.name}” created.`,
      };
    case "assignment-confirmed":
      return {
        ...state,
        notice: `${action.added} new assignments saved. ${action.alreadyAssigned} households were already assigned. Current records are being refreshed.`,
      };
    case "dismiss":
      return { ...state, notice: null };
    case "create": {
      const result = validateDistribution(state.draft.fields);
      if (!result.valid || state.rounds.some((round) => round.id === action.id)) return state;
      const round: DistributionRoundPreview = {
        id: action.id,
        ...result.payload,
        status: "planned",
        assigned: 0,
        completed: 0,
      };
      const assignments = confirmPreviewAssignments(
        state.assignments,
        round,
        state.draft.selectedIds,
        action.candidates,
      );
      return {
        ...state,
        rounds: [round, ...state.rounds],
        assignments,
        draft: emptyDraft(),
        draftRevision: state.draftRevision + 1,
        notice: `Round “${round.name}” created.`,
      };
    }
    case "assign": {
      const round = state.rounds.find((item) => item.id === action.roundId);
      if (!round) return state;
      const assignments = confirmPreviewAssignments(
        state.assignments,
        round,
        action.ids,
        action.candidates,
      );
      if (assignments === state.assignments) return state;
      const count = assignments.confirmation!.count;
      return {
        ...state,
        assignments,
        notice: `${count} ${count === 1 ? "household" : "households"} assigned to ${round.name}.`,
      };
    }
  }
}

const SessionContext = createContext<{
  state: DistributionSession;
  rounds: readonly DistributionRoundPreview[];
  beneficiaries: readonly DemoBeneficiary[];
  dispatch: React.Dispatch<DistributionAction>;
  creation: CreationController;
  live: boolean;
} | null>(null);

export function DistributionSessionProvider({
  children,
  initialRounds = MOCK_DISTRIBUTIONS,
  beneficiaries = MOCK_BENEFICIARIES,
  live = false,
  creationController,
}: {
  children: ReactNode;
  initialRounds?: readonly DistributionRoundPreview[];
  beneficiaries?: readonly DemoBeneficiary[];
  live?: boolean;
  creationController?: CreationController;
}) {
  const [creation] = useState(() => creationController ?? new CreationController());
  const [state, dispatch] = useReducer(distributionReducer, {
    rounds: live ? [] : initialRounds,
    assignments: { byRound: {}, confirmation: null },
    draft: emptyDraft(),
    draftRevision: 0,
    notice: null,
  });
  const rounds = useMemo(
    () =>
      state.rounds.map((round) => {
        const additions = locallyAssignedIds(state.assignments, round.id);
        return {
          ...round,
          assigned: round.assigned + additions.length,
          pending: round.pending === undefined ? undefined : round.pending + additions.length,
          assignedBeneficiaryIds: [
            ...new Set([...(round.assignedBeneficiaryIds ?? []), ...additions]),
          ],
        };
      }),
    [state.rounds, state.assignments],
  );
  return (
    <SessionContext.Provider
      value={{ state, rounds, beneficiaries: live ? [] : beneficiaries, dispatch, creation, live }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useDistributionSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("Distribution screens require DistributionSessionProvider.");
  return context;
}
