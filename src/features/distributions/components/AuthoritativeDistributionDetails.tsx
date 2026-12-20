"use client";

import { useState, type ReactNode } from "react";
import { ActionLink } from "../../../components/ui/ActionLink";
import { EmptyState } from "../../../components/ui/EmptyState";
import { LoadingState } from "../../../components/ui/LoadingState";
import { PageHeader } from "../../../components/ui/PageHeader";
import { historicalPickupHref, reportHref, ROUTES } from "../../../config/routes";
import { canAssignBeneficiaries } from "../assignment-preview";
import { ASSIGNMENT_READ_ONLY_NOTICE, formatDistributionDate } from "../content";
import type { DistributionReadAdapter } from "../distribution-read";
import type { DistributionRound } from "../types";
import { useDistributionDetails, useRoundBeneficiaries } from "../use-distribution-reads";
import { AssignmentPagination } from "./AssignmentPagination";
import { DistributionReadFailure } from "./DistributionReadFailure";
import { DistributionStatus } from "./DistributionStatus";
import { RoundTransitions } from "./RoundActivation";

const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Beirut",
});

export function AuthoritativeDistributionDetails({
  roundId,
  adapter,
  assignmentAction,
}: {
  roundId: string;
  adapter?: DistributionReadAdapter;
  assignmentAction?: (round: DistributionRound) => ReactNode;
}) {
  const result = useDistributionDetails(roundId, adapter);
  return (
    <section className="min-w-0" aria-label="Distribution details">
      <ActionLink href={ROUTES.distributions} variant="ghost" size="sm" className="mb-4">
        Back to distributions
      </ActionLink>
      {result.status === "loading" && <LoadingState layout="content" />}
      {result.status === "error" && (
        <DistributionReadFailure
          message={result.error.message}
          onRetry={result.error.code === "invalid-round-id" ? undefined : result.retry}
        />
      )}
      {result.status === "not-found" && (
        <PageHeader
          title="Round not available"
          description="Return to distributions to choose a round."
        />
      )}
      {result.status === "success" && (
        <StoredAssignments
          key={roundId}
          round={result.data}
          adapter={adapter}
          assignmentAction={assignmentAction}
        />
      )}
    </section>
  );
}

function StoredAssignments({
  round,
  adapter,
  assignmentAction,
}: {
  round: DistributionRound;
  adapter?: DistributionReadAdapter;
  assignmentAction?: (round: DistributionRound) => ReactNode;
}) {
  const [page, setPage] = useState(1);
  const result = useRoundBeneficiaries(round.id, { page }, adapter);
  const data = "data" in result ? result.data : undefined;
  const canAssign = canAssignBeneficiaries(round.status);
  const offset = data ? (data.page - 1) * data.pageSize : 0;

  return (
    <>
      <PageHeader
        title={round.name}
        description={formatDistributionDate(round.distribution_date)}
        className="mb-6 [&>div]:min-w-0 [&_h1]:[overflow-wrap:anywhere]"
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <DistributionStatus status={round.status} />
            <ActionLink href={reportHref(round.id)} variant="secondary" size="sm">
              View report
            </ActionLink>
            {round.status === "active" && (
              <ActionLink
                href={`${ROUTES.verify}?round_id=${encodeURIComponent(round.id)}`}
                variant="secondary"
              >
                Verify pickups
              </ActionLink>
            )}
            {(round.status === "completed" || round.status === "cancelled") && (
              <ActionLink href={historicalPickupHref(round.id)} variant="secondary">
                Check pickup status
              </ActionLink>
            )}
          </div>
        }
      />
      <dl className="grid grid-cols-3 gap-3 border-y border-line py-5">
        {[
          ["Assigned households", data?.total],
          ["Completed pickups", data?.pickupTotals?.completed],
          ["Pending pickups", data?.pickupTotals?.pending],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-ink-muted sm:text-sm">{label}</dt>
            <dd className="mt-2 text-sm font-semibold tabular-nums text-primary sm:text-lg">
              {value ?? (result.status === "loading" ? "Loading" : "Unavailable")}
            </dd>
          </div>
        ))}
      </dl>
      {(round.status === "planned" || round.status === "active") && (
        <div className="mt-5">
          <RoundTransitions
            roundId={round.id}
            targets={round.status === "planned" ? ["active", "cancelled"] : ["completed"]}
          />
        </div>
      )}
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Household assignments</h2>
        {canAssign && assignmentAction?.(round)}
      </div>
      {!canAssign && <p className="mb-4 text-sm text-ink-muted">{ASSIGNMENT_READ_ONLY_NOTICE}</p>}
      {result.status === "loading" && <LoadingState layout="content" />}
      {result.status === "error" && (
        <DistributionReadFailure message={result.error.message} onRetry={result.retry} />
      )}
      {result.status === "empty" && <EmptyState icon="rounds" title="No households assigned yet" />}
      {data && data.rows.length > 0 && (
        <>
          <ul
            aria-label="Stored household assignments"
            className="divide-y divide-line rounded-2xl border border-line bg-surface-raised"
          >
            {data.rows.map(({ id, assigned_at, beneficiary, pickup }) => (
              <li key={id} className="grid gap-2 p-4 text-sm sm:grid-cols-2">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="font-semibold">
                    {beneficiary?.family_name ?? "Household details unavailable"}
                  </p>
                  {beneficiary && <p className="text-ink-muted">{beneficiary.area}</p>}
                </div>
                <div className="text-ink-muted sm:text-right">
                  <div>
                    Assigned <Timestamp value={assigned_at} />
                  </div>
                  {pickup ? (
                    <div className="text-success-strong">
                      Collected <Timestamp value={pickup.picked_up_at} />
                    </div>
                  ) : (
                    <div>
                      {data.pickupVisibility === "complete"
                        ? beneficiary?.status === "active"
                          ? "Pending pickup"
                          : beneficiary
                            ? "Ineligible for pickup"
                            : "Household eligibility unavailable"
                        : "Pickup status unavailable"}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {data.pageCount > 1 && (
            <AssignmentPagination
              {...data}
              start={offset + 1}
              end={offset + data.rows.length}
              onPageChange={setPage}
              label="Stored household assignments"
            />
          )}
        </>
      )}
    </>
  );
}

function Timestamp({ value }: { value: string }) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? (
    <span>date unavailable</span>
  ) : (
    <time dateTime={value}>{dateTime.format(date)} (Beirut)</time>
  );
}
