"use client";

import { useRouter } from "next/navigation";
import { PageHeader } from "../../../components/ui/PageHeader";
import { distributionHref } from "../../../config/routes";
import { locallyAssignedIds } from "../assignment-preview";
import { useDistributionSession } from "../distribution-session";
import { BeneficiaryAssignment } from "./BeneficiaryAssignment";
import { DistributionDetails } from "./DistributionDetails";
import { DistributionFrame } from "./DistributionFrame";

export function DistributionRoundScreen({
  roundId,
  assign = false,
}: {
  roundId: string;
  assign?: boolean;
}) {
  const { rounds, state, dispatch, beneficiaries } = useDistributionSession();
  const router = useRouter();
  const round = rounds.find((item) => item.id === roundId);
  const added = locallyAssignedIds(state.assignments, roundId);
  return (
    <DistributionFrame feedback={!assign}>
      {!round ? (
        <PageHeader
          title="Round not available"
          description="Return to distributions to choose a round."
        />
      ) : assign ? (
        <BeneficiaryAssignment
          key={`${round.id}:${round.assigned}:${router.bfcacheId}`}
          round={round}
          beneficiaries={beneficiaries}
          assignedIds={round.assignedBeneficiaryIds ?? []}
          onCancel={() => router.replace(distributionHref(round.id))}
          onConfirm={(ids) => {
            dispatch({ type: "assign", roundId: round.id, ids, candidates: beneficiaries });
            router.replace(distributionHref(round.id));
          }}
        />
      ) : (
        <DistributionDetails
          round={round}
          locallyAdded={beneficiaries.filter((record) => added.includes(record.id))}
        />
      )}
    </DistributionFrame>
  );
}
