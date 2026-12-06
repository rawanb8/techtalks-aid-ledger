"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ActionLink } from "../../../components/ui/ActionLink";
import { Button } from "../../../components/ui/Button";
import { EmptyState } from "../../../components/ui/EmptyState";
import { PageHeader } from "../../../components/ui/PageHeader";
import { Input } from "../../../components/ui/form/Input";
import { ROUTES, distributionHref, distributionStepHref } from "../../../config/routes";
import { paginate, normalizeSearch } from "../beneficiary-query";
import { DISTRIBUTION_STATUS_CONFIG, formatDistributionDate } from "../content";
import { useDistributionSession } from "../distribution-session";
import type { DistributionSort } from "../distribution-read";
import { DISTRIBUTION_STATUSES, type DistributionRound, type DistributionStatus } from "../types";
import { assignmentSelectClass } from "./AssignmentPagination";
import { DistributionFrame } from "./DistributionFrame";
import { DistributionStatus as Status } from "./DistributionStatus";

export function DistributionList() {
  const { state } = useDistributionSession();
  return <RoundTable key={state.rounds.length} />;
}
function RoundTable() {
  const { rounds, state, dispatch } = useDistributionSession();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<RoundFilter>("all");
  const [sort, setSort] = useState<DistributionSort>("date-desc");
  const [page, setPage] = useState(1);
  const matches = useMemo(
    () =>
      rounds
        .filter(
          (round) =>
            (filter === "all" || round.status === filter) &&
            normalizeSearch(round.name).includes(normalizeSearch(search)),
        )
        .sort((a, b) => {
          const comparison =
            sort === "name-asc"
              ? a.name.localeCompare(b.name)
              : a.distribution_date.localeCompare(b.distribution_date);
          return (sort === "date-desc" ? -comparison : comparison) || a.id.localeCompare(b.id);
        }),
    [rounds, filter, search, sort],
  );
  const result = paginate(matches, page, 15);
  const hasDraft = Boolean(
    state.draft.fields.name ||
    state.draft.fields.distribution_date ||
    state.draft.selectedIds.length,
  );
  function resetFilters() {
    setSearch("");
    setFilter("all");
    setPage(1);
  }
  return (
    <DistributionFrame back={false}>
      <PageHeader
        title="Distributions"
        description="Plan rounds and manage household pickups."
        className="mb-6 [&_h1]:text-3xl sm:[&_h1]:text-4xl"
        actions={
          <ActionLink href={ROUTES.newDistribution} onClick={() => dispatch({ type: "discard" })}>
            Create distribution round
          </ActionLink>
        }
      />
      {hasDraft && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-y border-line py-3 text-sm">
          <p className="min-w-0 break-words">
            <span className="font-semibold">Draft in progress</span> ·{" "}
            {state.draft.fields.name || "Untitled round"}
          </p>
          <div className="flex gap-2">
            <ActionLink size="sm" variant="secondary" href={distributionStepHref("details")}>
              Continue draft
            </ActionLink>
            <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "discard" })}>
              Discard draft
            </Button>
          </div>
        </div>
      )}
      <dl aria-label="Round totals" className="mb-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {[
          { label: "Total rounds", count: rounds.length },
          ...DISTRIBUTION_STATUSES.map((status) => ({
            label: DISTRIBUTION_STATUS_CONFIG[status].label,
            count: rounds.filter((round) => round.status === status).length,
          })),
        ].map((stat) => (
          <div key={stat.label} className="flex gap-2">
            <dt className="text-ink-muted">{stat.label}</dt>
            <dd className="font-semibold tabular-nums text-ink">{stat.count}</dd>
          </div>
        ))}
      </dl>
      <DistributionListControls
        search={search}
        filter={filter}
        sort={sort}
        onSearch={(value) => {
          setSearch(value);
          setPage(1);
        }}
        onFilter={(value) => {
          setFilter(value);
          setPage(1);
        }}
        onSort={(value) => {
          setSort(value);
          setPage(1);
        }}
      />
      {matches.length === 0 ? (
        <NoDistributionRounds filtered={rounds.length > 0} onClear={resetFilters} />
      ) : (
        <DistributionRoundTable rows={result.rows} showStats />
      )}
      <DistributionListPagination result={result} onPageChange={setPage} />
    </DistributionFrame>
  );
}

export type RoundFilter = "all" | DistributionStatus;

export function DistributionListControls({
  search,
  filter,
  sort,
  onSearch,
  onFilter,
  onSort,
}: {
  search: string;
  filter: RoundFilter;
  sort: DistributionSort;
  onSearch: (value: string) => void;
  onFilter: (value: RoundFilter) => void;
  onSort: (value: DistributionSort) => void;
}) {
  return (
    <div className="mb-4 grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)_minmax(9rem,12rem)]">
      <div>
        <label htmlFor="round-search" className="mb-2 block text-sm font-semibold">
          Search rounds
        </label>
        <Input
          id="round-search"
          type="search"
          placeholder="Distribution name"
          value={search}
          onChange={(event) => {
            onSearch(event.target.value);
          }}
        />
      </div>
      <div>
        <label htmlFor="round-status" className="mb-2 block text-sm font-semibold">
          Status
        </label>
        <select
          id="round-status"
          className={assignmentSelectClass}
          value={filter}
          onChange={(event) => {
            onFilter(event.target.value as RoundFilter);
          }}
        >
          <option value="all">All statuses</option>
          {DISTRIBUTION_STATUSES.map((status) => (
            <option key={status} value={status}>
              {DISTRIBUTION_STATUS_CONFIG[status].label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="round-sort" className="mb-2 block text-sm font-semibold">
          Sort rounds
        </label>
        <select
          id="round-sort"
          className={assignmentSelectClass}
          value={sort}
          onChange={(event) => {
            onSort(event.target.value as DistributionSort);
          }}
        >
          <option value="date-desc">Date: newest first</option>
          <option value="date-asc">Date: oldest first</option>
          <option value="name-asc">Name A–Z</option>
        </select>
      </div>
    </div>
  );
}

export function NoDistributionRounds({
  filtered,
  onClear,
}: {
  filtered: boolean;
  onClear: () => void;
}) {
  return (
    <EmptyState
      icon="rounds"
      title={filtered ? "No rounds match" : "No distribution rounds"}
      description={
        filtered ? "Try a different name or status." : "Create a distribution round to get started."
      }
      actions={
        filtered && (
          <Button variant="secondary" onClick={onClear}>
            Clear filters
          </Button>
        )
      }
    />
  );
}

export function DistributionRoundTable({
  rows,
  showStats = false,
}: {
  rows: readonly (DistributionRound & {
    assigned?: number;
    completed?: number;
    pending?: number;
  })[];
  showStats?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface-raised">
      <table className="w-full table-fixed text-left text-sm">
        <caption className="sr-only">Distribution rounds</caption>
        <thead className="border-b border-line bg-surface-muted text-xs text-ink-muted">
          <tr>
            <th scope="col" className="px-4 py-3">
              Distribution round
            </th>
            <th scope="col" className="hidden px-4 py-3 md:table-cell">
              Scheduled date
            </th>
            <th scope="col" className="w-28 px-3 py-3 sm:w-auto">
              Status
            </th>
            {showStats && (
              <>
                <th scope="col" className="hidden px-4 py-3 sm:table-cell">
                  Households
                </th>
                <th scope="col" className="hidden px-4 py-3 lg:table-cell">
                  Pickups
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((round) => (
            <tr key={round.id} className="hover:bg-surface-muted">
              <th scope="row" className="px-4 py-4 font-normal">
                <Link
                  href={distributionHref(round.id)}
                  className="[overflow-wrap:anywhere] font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {round.name}
                </Link>
                <p className="mt-1 text-xs text-ink-muted md:hidden">
                  {formatDistributionDate(round.distribution_date)}
                </p>
                {showStats && (
                  <>
                    <p className="mt-1 text-xs text-ink-muted sm:hidden">
                      {round.assigned} households · {round.completed} picked up
                    </p>
                  </>
                )}
              </th>
              <td className="hidden px-4 py-4 text-ink-muted md:table-cell">
                <time dateTime={round.distribution_date}>
                  {formatDistributionDate(round.distribution_date)}
                </time>
              </td>
              <td className="px-3 py-4">
                <Status status={round.status} />
              </td>
              {showStats && round.assigned !== undefined && round.completed !== undefined && (
                <>
                  <td className="hidden px-4 py-4 tabular-nums sm:table-cell">{round.assigned}</td>
                  <td className="hidden px-4 py-4 lg:table-cell">
                    <span className="tabular-nums">
                      {round.completed} / {round.assigned}
                    </span>
                    <span className="mt-1 block text-xs text-ink-muted">
                      {round.pending ?? round.assigned - round.completed} pending
                    </span>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DistributionListPagination({
  result,
  onPageChange,
}: {
  result: { page: number; pageCount: number; start: number; end: number; total: number };
  onPageChange: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Distribution rounds pagination"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-muted"
    >
      <p role="status">
        Showing {result.start}–{result.end} of {result.total} rounds
      </p>
      {result.pageCount > 1 && (
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={result.page === 1}
            onClick={() => onPageChange(result.page - 1)}
          >
            Previous
          </Button>
          <span>
            Page {result.page} of {result.pageCount}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={result.page === result.pageCount}
            onClick={() => onPageChange(result.page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </nav>
  );
}
