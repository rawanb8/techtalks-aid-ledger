"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { PageHeader } from "../../../components/ui/PageHeader";
import { DISTRIBUTION_STATUS_CONFIG } from "../content";
import type { DistributionFields } from "../distribution-validation";
import { MOCK_DISTRIBUTIONS } from "../mock-data";
import {
  DISTRIBUTION_STATUSES,
  type DistributionRoundPreview,
  type DistributionStatus,
} from "../types";
import { DistributionCard } from "./DistributionCard";
import { DistributionDetails } from "./DistributionDetails";
import { DistributionForm } from "./DistributionForm";

type StatusFilter = "all" | DistributionStatus;
type DistributionView =
  | { type: "list"; focus?: "create" | { roundId: string } }
  | { type: "create" }
  | { type: "details"; roundId: string };

interface DistributionListProps {
  rounds?: readonly DistributionRoundPreview[];
}

export function DistributionList({ rounds = MOCK_DISTRIBUTIONS }: DistributionListProps) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [view, setView] = useState<DistributionView>({ type: "list" });
  const [createdRounds, setCreatedRounds] = useState<DistributionRoundPreview[]>([]);
  const viewRef = useRef<HTMLElement>(null);
  const allRounds = [...createdRounds, ...rounds];
  const newestRound = createdRounds[0];
  const selectedRound =
    view.type === "details" ? allRounds.find((round) => round.id === view.roundId) : undefined;
  const visibleRounds = allRounds.filter((round) => filter === "all" || round.status === filter);

  // Local view changes do not trigger Next.js navigation focus management.
  useEffect(() => {
    if (view.type === "create") {
      const heading = viewRef.current?.querySelector("h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    } else if (view.type === "details") {
      viewRef.current?.focus();
    } else if (view.focus === "create") {
      viewRef.current?.querySelector<HTMLButtonElement>("#create-distribution-round")?.focus();
    } else if (view.focus) {
      viewRef.current
        ?.querySelector<HTMLButtonElement>(`[data-round-id="${view.focus.roundId}"]`)
        ?.focus();
    }
  }, [view]);

  function createRound(fields: DistributionFields) {
    const round: DistributionRoundPreview = {
      id: `demo-round-${crypto.randomUUID()}`,
      ...fields,
      status: "planned",
      assigned: 0,
      completed: 0,
    };
    setCreatedRounds((previous) => [round, ...previous]);
    setFilter("all");
    setView({ type: "list", focus: { roundId: round.id } });
  }

  const stats = [
    { label: "Total rounds", value: allRounds.length },
    ...DISTRIBUTION_STATUSES.map((status) => ({
      label: DISTRIBUTION_STATUS_CONFIG[status].label,
      value: allRounds.filter((round) => round.status === status).length,
    })),
  ];

  return (
    <section
      ref={viewRef}
      tabIndex={-1}
      aria-label={
        view.type === "create"
          ? "Create distribution round"
          : selectedRound
            ? `Distribution details for ${selectedRound.name}`
            : "Distributions"
      }
    >
      <div role="status" aria-live="polite" aria-atomic="true">
        {newestRound && (
          <p
            key={newestRound.id}
            className="mb-6 break-words rounded-2xl bg-success-soft px-4 py-3 text-sm text-success-strong"
          >
            Round &quot;{newestRound.name}&quot; was created only in this preview.
          </p>
        )}
      </div>
      {view.type === "create" ? (
        <DistributionForm
          onCreate={createRound}
          onCancel={() => setView({ type: "list", focus: "create" })}
        />
      ) : selectedRound ? (
        <DistributionDetails
          round={selectedRound}
          onBack={() => setView({ type: "list", focus: { roundId: selectedRound.id } })}
        />
      ) : (
        <>
          <PageHeader
            kicker="Distribution rounds"
            title="Distributions"
            description="Explore demonstration aid rounds and preview household pickup progress."
            actions={
              <Button id="create-distribution-round" onClick={() => setView({ type: "create" })}>
                Create distribution round
              </Button>
            }
            className="lg:max-xl:flex-col lg:max-xl:items-start"
          />
          <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            {stats.map((stat) => (
              <Card key={stat.label}>
                <dl>
                  <dt className="text-sm text-ink-muted">{stat.label}</dt>
                  <dd className="mt-2 font-display text-3xl font-semibold text-primary">
                    {stat.value}
                  </dd>
                </dl>
              </Card>
            ))}
          </div>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-semibold text-ink">Distribution rounds</h2>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="distribution-status-filter" className="text-sm text-ink-muted">
                Status
              </label>
              <select
                id="distribution-status-filter"
                value={filter}
                onChange={(event) => {
                  const value = event.target.value;
                  const status = DISTRIBUTION_STATUSES.find((status) => status === value);
                  setFilter(status ?? "all");
                }}
                className="min-h-11 rounded-xl border border-line-strong bg-surface-raised px-4 py-2 text-sm text-ink"
              >
                <option value="all">All statuses</option>
                {DISTRIBUTION_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {DISTRIBUTION_STATUS_CONFIG[status].label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p role="status" className="mb-4 text-sm text-ink-muted">
            Showing {visibleRounds.length} of {allRounds.length} synthetic rounds
          </p>
          {visibleRounds.length === 0 ? (
            <EmptyState
              icon="rounds"
              title={
                allRounds.length === 0 ? "No demonstration rounds" : "No rounds match this status"
              }
              description={
                allRounds.length === 0
                  ? "There are no synthetic distribution rounds to preview."
                  : "Choose another status or show all rounds to continue browsing."
              }
              actions={
                filter !== "all" && (
                  <Button variant="secondary" onClick={() => setFilter("all")}>
                    Show all rounds
                  </Button>
                )
              }
            />
          ) : (
            <ul className="grid gap-4 xl:grid-cols-2">
              {visibleRounds.map((round) => (
                <li key={round.id} className="min-w-0">
                  <DistributionCard
                    round={round}
                    onView={() => setView({ type: "details", roundId: round.id })}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
