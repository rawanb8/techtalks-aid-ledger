"use client";
import { ActionLink } from "../../../components/ui/ActionLink";
import { assignmentHref } from "../../../config/routes";
import { AuthoritativeDistributionDetails } from "./AuthoritativeDistributionDetails";

export function StoredDistributionDetails({ roundId }: { roundId: string }) {
  return (
    <AuthoritativeDistributionDetails
      roundId={roundId}
      assignmentAction={(round) => (
        <ActionLink href={assignmentHref(round.id)}>Assign beneficiaries</ActionLink>
      )}
    />
  );
}
