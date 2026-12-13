"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { ActionLink } from "../../components/ui/ActionLink";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { LoadingState } from "../../components/ui/LoadingState";
import { PageHeader } from "../../components/ui/PageHeader";
import { ROUTES } from "../../config/routes";
import { DistributionStatus } from "../distributions/components/DistributionStatus";
import { formatDistributionDate } from "../distributions/content";
import type { ReportResult, RoundReport } from "./report";

export function ReportsScreen({ result }: { result: ReportResult }) {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();
  const canRefresh = ["ready", "error", "unavailable"].includes(result.status);

  return (
    <section className="min-w-0" aria-label="Distribution reports">
      <PageHeader
        title="Reports"
        description="Review household assignments and pickups by distribution round."
        actions={
          <>
            <ActionLink href={ROUTES.distributions} variant="secondary">
              Choose a round
            </ActionLink>
            {canRefresh && (
              <Button
                variant="secondary"
                disabled={isRefreshing}
                onClick={() => startTransition(() => router.refresh())}
              >
                {result.status === "ready" ? "Refresh report" : "Try again"}
              </Button>
            )}
          </>
        }
      />
      {isRefreshing ? <LoadingState layout="content" /> : <ReportContent result={result} />}
    </section>
  );
}

function ReportContent({ result }: { result: ReportResult }) {
  switch (result.status) {
    case "ready":
      return <ReportMetrics report={result.report} />;
    case "unselected":
      return (
        <EmptyState
          icon="rounds"
          title="Choose a distribution round"
          description="Open a round in Distributions and select View report."
        />
      );
    case "not-found":
      return <EmptyState icon="rounds" title="Distribution round unavailable" />;
    case "unavailable":
      return (
        <Alert tone="info" title="Reporting service unavailable">
          Live report totals will appear when the reporting service is available.
        </Alert>
      );
    case "error":
      return <Alert tone="danger">The report could not be loaded. Try again.</Alert>;
  }
}

function ReportMetrics({ report: { round, stats } }: { report: RoundReport }) {
  const { assigned, completed, pending } = stats;
  const ineligible = assigned - completed - pending;
  const metrics = [
    { label: "Assigned households", total: assigned },
    { label: "Completed pickups", total: completed },
    { label: "Pending pickups", total: pending },
  ];
  if (ineligible > 0)
    metrics.push({ label: "Ineligible uncollected households", total: ineligible });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold break-words text-ink">{round.name}</h2>
          <time className="text-sm text-ink-muted" dateTime={round.distribution_date}>
            {formatDistributionDate(round.distribution_date)}
          </time>
        </div>
        <DistributionStatus status={round.status} />
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Round totals">
        {metrics.map(({ label, total }) => (
          <Card key={label} padding="sm" className="min-w-0">
            <dt className="text-sm text-ink-muted">{label}</dt>
            <dd className="mt-2 text-2xl font-semibold break-words tabular-nums text-primary">
              {total.toLocaleString("en-GB")}
            </dd>
          </Card>
        ))}
      </dl>
      {assigned === 0 && <EmptyState icon="rounds" title="No households assigned yet" />}
      {ineligible > 0 && (
        <p className="text-sm text-ink-muted">
          Ineligible uncollected households are included in Assigned households. Pending pickups
          counts eligible households still waiting to collect.
        </p>
      )}
    </div>
  );
}
