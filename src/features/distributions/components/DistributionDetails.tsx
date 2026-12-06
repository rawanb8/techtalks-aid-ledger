import { ActionLink } from "../../../components/ui/ActionLink";
import { PageHeader } from "../../../components/ui/PageHeader";
import { assignmentHref } from "../../../config/routes";
import { canAssignBeneficiaries } from "../assignment-preview";
import { ASSIGNMENT_READ_ONLY_NOTICE, formatDistributionDate } from "../content";
import type { DemoBeneficiary, DistributionRoundPreview } from "../types";
import { DistributionStatus } from "./DistributionStatus";

export function DistributionDetails({
  round,
  locallyAdded = [],
}: {
  round: DistributionRoundPreview;
  locallyAdded?: readonly DemoBeneficiary[];
}) {
  return (
    <>
      <PageHeader
        title={round.name}
        description={formatDistributionDate(round.distribution_date)}
        className="mb-6 [&>div]:min-w-0 [&_h1]:text-3xl [&_h1]:[overflow-wrap:anywhere]"
        actions={<DistributionStatus status={round.status} />}
      />
      <dl className="grid grid-cols-3 gap-3 border-y border-line py-5">
        {[
          { label: "Assigned households", value: round.assigned },
          { label: "Completed pickups", value: round.completed },
          { label: "Pending pickups", value: round.pending ?? round.assigned - round.completed },
        ].map((stat) => (
          <div key={stat.label}>
            <dt className="text-xs text-ink-muted sm:text-sm">{stat.label}</dt>
            <dd className="mt-2 text-2xl font-semibold tabular-nums text-primary">{stat.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Household assignments</h2>
        {canAssignBeneficiaries(round.status) && (
          <ActionLink href={assignmentHref(round.id)}>Assign beneficiaries</ActionLink>
        )}
      </div>
      <p className="mt-2 text-sm text-ink-muted">
        {canAssignBeneficiaries(round.status)
          ? round.assigned
            ? `${round.completed} of ${round.assigned} households have collected aid.`
            : "No households assigned yet."
          : ASSIGNMENT_READ_ONLY_NOTICE}
      </p>
      {round.assigned > 0 && (
        <progress
          className="mt-4 h-2 w-full accent-primary"
          max={round.assigned}
          value={round.completed}
          aria-label="Distribution completion progress"
        />
      )}
      {locallyAdded.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-semibold">Recently assigned ({locallyAdded.length})</h3>
          <ul className="divide-y divide-line">
            {locallyAdded.slice(0, 5).map((record) => (
              <li key={record.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span className="min-w-0 max-w-full break-words font-medium">
                  {record.family_name} · {record.area}
                </span>
                <span className="text-ink-muted">Pending pickup</span>
              </li>
            ))}
          </ul>
          {locallyAdded.length > 5 && (
            <p className="mt-2 text-xs text-ink-muted">
              And {locallyAdded.length - 5} more households.
            </p>
          )}
        </div>
      )}
    </>
  );
}
