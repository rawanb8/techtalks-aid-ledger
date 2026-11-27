"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { EmptyState } from "../../../components/ui/EmptyState";
import { PageHeader } from "../../../components/ui/PageHeader";
import { DISTRIBUTION_STATUS_CONFIG } from "../content";
import { MOCK_DISTRIBUTIONS } from "../mock-data";
import {
  DISTRIBUTION_STATUSES,
  type DistributionRoundPreview,
  type DistributionStatus,
} from "../types";
import { DistributionCard } from "./DistributionCard";
import { DistributionDetails } from "./DistributionDetails";

type StatusFilter = "all" | DistributionStatus;

interface DistributionListProps {
  rounds?: readonly DistributionRoundPreview[];
}

export function DistributionList({ rounds = MOCK_DISTRIBUTIONS }: DistributionListProps) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const viewRef = useRef<HTMLElement>(null);
  const lastViewedId = useRef<string | null>(null);
  const selectedRound = rounds.find((round) => round.id === selectedId);
  const visibleRounds = rounds.filter((round) => filter === "all" || round.status === filter);

  // Local view changes do not trigger Next.js navigation focus management.
  useEffect(() => {
    if (selectedId) {
      viewRef.current?.focus();
    } else if (lastViewedId.current) {
      viewRef.current
        ?.querySelector<HTMLButtonElement>(`[data-round-id="${lastViewedId.current}"]`)
        ?.focus();
    }
    lastViewedId.current = selectedId;
  }, [selectedId]);

  const stats = [
    { label: "Total rounds", value: rounds.length },
    ...(["planned", "active", "completed"] as const).map((status) => ({
      label: DISTRIBUTION_STATUS_CONFIG[status].label,
      value: rounds.filter((round) => round.status === status).length,
    })),
  ];

  return (
    <section
      ref={viewRef}
      tabIndex={-1}
      aria-label={
        selectedRound ? `Distribution details for ${selectedRound.name}` : "Distributions"
      }
    >
      <Card tone="muted" padding="sm" role="note" className="mb-6 text-sm text-ink-muted">
        <p className="font-semibold text-ink">Sprint 2 prototype</p>
        <p className="mt-1">
          All distribution data, statuses and counts are synthetic. No database writes occur.
        </p>
      </Card>
      {selectedRound ? (
        <DistributionDetails round={selectedRound} onBack={() => setSelectedId(null)} />
      ) : (
        <>
          <PageHeader
            kicker="Distribution rounds"
            title="Distributions"
            description="Explore demonstration aid rounds and preview household pickup progress."
          />
          <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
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
            Showing {visibleRounds.length} of {rounds.length} synthetic rounds
          </p>
          {visibleRounds.length === 0 ? (
            <EmptyState
              icon="rounds"
              title={
                rounds.length === 0 ? "No demonstration rounds" : "No rounds match this status"
              }
              description={
                rounds.length === 0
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
                  <DistributionCard round={round} onView={() => setSelectedId(round.id)} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
