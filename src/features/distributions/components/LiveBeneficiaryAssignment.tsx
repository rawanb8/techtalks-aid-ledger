"use client";
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionLink } from "../../../components/ui/ActionLink";
import { LoadingState } from "../../../components/ui/LoadingState";
import { distributionHref } from "../../../config/routes";
import {
  assignmentCandidateAdapter,
  type AssignmentCandidate,
  type AssignmentCandidateAdapter,
  type CandidatePage,
} from "../assignment-candidates";
import { DEFAULT_BENEFICIARY_QUERY } from "../beneficiary-query";
import { useAssignmentCandidates } from "../use-assignment-candidates";
import { submitRoundAssignments } from "../round-assignment";
import { refreshDistributionReads } from "../distribution-invalidation";
import { useDistributionSession } from "../distribution-session";
import type { AssignmentOutcome } from "../assignment-submission";
import { BeneficiaryAssignment } from "./BeneficiaryAssignment";
import { DistributionReadFailure } from "./DistributionReadFailure";
import { LiveHouseholdPicker } from "./LiveHouseholdPicker";

export function LiveBeneficiaryAssignment({
  roundId,
  adapter = assignmentCandidateAdapter,
  submit = submitRoundAssignments,
}: {
  roundId: string;
  adapter?: AssignmentCandidateAdapter;
  submit?: (roundId: string, ids: readonly string[]) => Promise<AssignmentOutcome>;
}) {
  const router = useRouter();
  // History preserves an uncertain workspace until explicit reconciliation.
  return (
    <LiveAssignmentWorkspace
      key={`${roundId}:${router.bfcacheId}`}
      roundId={roundId}
      adapter={adapter}
      submit={submit}
    />
  );
}
function LiveAssignmentWorkspace({
  roundId,
  adapter,
  submit,
}: {
  roundId: string;
  adapter: AssignmentCandidateAdapter;
  submit: (roundId: string, ids: readonly string[]) => Promise<AssignmentOutcome>;
}) {
  const result = useAssignmentCandidates(roundId, DEFAULT_BENEFICIARY_QUERY, 1, 25, "[]", adapter);
  const [records, setRecords] = useState<AssignmentCandidate[]>([]);
  const [reconciled, setReconciled] = useState<CandidatePage>();
  const [pickerRevision, setPickerRevision] = useState(0);
  const { dispatch } = useDistributionSession();
  const router = useRouter();
  const cache = useCallback(
    (incoming: AssignmentCandidate[]) =>
      setRecords((previous) => [
        ...new Map([...previous, ...incoming].map((row) => [row.id, row])).values(),
      ]),
    [],
  );
  const assignedIds = useMemo(
    () => records.filter((record) => record.assignedToRound).map((record) => record.id),
    [records],
  );
  function back() {
    refreshDistributionReads();
    router.replace(distributionHref(roundId));
  }
  async function confirm(ids: readonly string[]): Promise<AssignmentOutcome> {
    const outcome = await submit(roundId, ids);
    if (outcome.status === "confirmed") {
      if (outcome.addedCount !== undefined && outcome.alreadyAssignedCount !== undefined)
        dispatch({
          type: "assignment-confirmed",
          added: outcome.addedCount,
          alreadyAssigned: outcome.alreadyAssignedCount,
        });
      refreshDistributionReads();
      router.replace(distributionHref(roundId));
    }
    return outcome;
  }
  async function reconcile(ids: readonly string[]) {
    const current: AssignmentCandidate[] = [];
    let response: CandidatePage | undefined;
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      response = await adapter.read(
        roundId,
        { ...DEFAULT_BENEFICIARY_QUERY, selectedOnly: true },
        page,
        100,
        ids,
      );
      if (response.pageCount > 10) throw new Error("Unexpected selection size");
      pages = response.pageCount;
      current.push(...response.items);
    }
    cache(current);
    setReconciled(response);
    setPickerRevision((revision) => revision + 1);
    return {
      assignedIds: current.filter((record) => record.assignedToRound).map((record) => record.id),
    };
  }
  if (result.status === "loading") return <LoadingState layout="content" />;
  if (result.status === "error")
    return <DistributionReadFailure message={result.error.message} onRetry={result.retry} />;
  if (!("data" in result)) return null;
  const data = reconciled ?? result.data;
  return (
    <>
      <ActionLink href={distributionHref(roundId)} variant="ghost" size="sm" className="mb-4">
        Back to round
      </ActionLink>
      <BeneficiaryAssignment
        round={{
          ...data.round,
          assigned: data.stats.assigned,
          completed: data.stats.completed,
          pending: data.stats.pending,
        }}
        assignedIds={assignedIds}
        beneficiaries={records}
        onCancel={back}
        submitAssignments={confirm}
        onReconcile={reconcile}
        renderPicker={(props) => (
          <LiveHouseholdPicker
            key={pickerRevision}
            {...props}
            roundId={roundId}
            adapter={adapter}
            onRecords={cache}
          />
        )}
      />
    </>
  );
}
