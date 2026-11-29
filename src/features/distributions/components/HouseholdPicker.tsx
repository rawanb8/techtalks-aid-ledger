"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "../../../components/ui/Button";
import { EmptyState } from "../../../components/ui/EmptyState";
import { assignmentUnavailableReason } from "../assignment-preview";
import {
  DEFAULT_BENEFICIARY_QUERY,
  EMPTY_ID_SET,
  indexBeneficiaries,
  paginate,
  queryBeneficiaries,
  selectEligibleIds,
  type BeneficiaryQuery,
} from "../beneficiary-query";
import type { DemoBeneficiary } from "../types";
import { AssignmentPagination } from "./AssignmentPagination";
import { BeneficiaryFilters } from "./BeneficiaryFilters";

interface HouseholdPickerProps {
  beneficiaries: readonly DemoBeneficiary[];
  assignedIds: readonly string[];
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (ids: ReadonlySet<string>) => void;
  actions: ReactNode;
}

/** One bounded, controlled selection workspace for creation and existing rounds. */
export function HouseholdPicker({
  beneficiaries,
  assignedIds,
  selectedIds,
  onSelectionChange,
  actions,
}: HouseholdPickerProps) {
  const [query, setQuery] = useState<BeneficiaryQuery>(DEFAULT_BENEFICIARY_QUERY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const pageCheckbox = useRef<HTMLInputElement>(null);
  const prefix = useId();
  const index = useMemo(() => indexBeneficiaries(beneficiaries), [beneficiaries]);
  const assignedSet = useMemo(() => new Set(assignedIds), [assignedIds]);
  const areas = useMemo(
    () => [...new Set(index.map(({ record }) => record.area))].sort((a, b) => a.localeCompare(b)),
    [index],
  );
  const hasTimestamps = index.length > 0 && index.every(({ record }) => Boolean(record.created_at));
  const selected = useMemo(
    () =>
      index
        .filter(
          ({ record }) =>
            selectedIds.has(record.id) && !assignmentUnavailableReason(record, assignedSet),
        )
        .map(({ record }) => record),
    [index, selectedIds, assignedSet],
  );
  const eligibleSelectedIds = useMemo(
    () => new Set(selected.map((record) => record.id)),
    [selected],
  );
  const selectedFilter = query.selectedOnly ? eligibleSelectedIds : EMPTY_ID_SET;
  const matches = useMemo(
    () => queryBeneficiaries(index, query, assignedSet, selectedFilter),
    [index, query, assignedSet, selectedFilter],
  );
  const eligibleMatches = useMemo(
    () => matches.filter((record) => !assignmentUnavailableReason(record, assignedSet)),
    [matches, assignedSet],
  );
  const result = paginate(matches, page, pageSize);
  const eligiblePage = result.rows.filter(
    (record) => !assignmentUnavailableReason(record, assignedSet),
  );
  const selectedOnPage = eligiblePage.filter((record) => eligibleSelectedIds.has(record.id)).length;
  const allPageSelected = eligiblePage.length > 0 && selectedOnPage === eligiblePage.length;
  const matchingIds = useMemo(() => new Set(matches.map((record) => record.id)), [matches]);
  const outsideFilters = selected.filter((record) => !matchingIds.has(record.id)).length;
  const newMatchingSelections = eligibleMatches.filter(
    (record) => !eligibleSelectedIds.has(record.id),
  ).length;
  const selectionLabel = `${selected.length} ${selected.length === 1 ? "household" : "households"} selected`;
  useEffect(() => {
    if (pageCheckbox.current)
      pageCheckbox.current.indeterminate = selectedOnPage > 0 && !allPageSelected;
  }, [selectedOnPage, allPageSelected]);
  function changeQuery(next: BeneficiaryQuery) {
    setQuery(next);
    setPage(1);
  }
  function remove(id: string) {
    onSelectionChange(new Set([...selectedIds].filter((value) => value !== id)));
  }
  function deselectPage() {
    const ids = new Set(result.rows.map((record) => record.id));
    onSelectionChange(new Set([...selectedIds].filter((id) => !ids.has(id))));
  }
  return (
    <div className="min-w-0">
      <BeneficiaryFilters
        query={query}
        areas={areas}
        hasTimestamps={hasTimestamps}
        onChange={changeQuery}
        onClear={() => changeQuery(DEFAULT_BENEFICIARY_QUERY)}
      />
      <aside
        aria-label="Selection summary"
        className="sticky top-16 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 border-y border-line-strong bg-canvas py-3"
      >
        <div className="min-w-0">
          <p role="status" aria-live="polite" className="text-sm font-semibold text-ink">
            {selectionLabel}
          </p>
          {outsideFilters > 0 && (
            <p className="mt-1 text-xs text-ink-muted">{outsideFilters} outside current filters</p>
          )}
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <button
              className="min-h-9 text-xs font-semibold text-primary underline underline-offset-4 disabled:text-ink-subtle"
              disabled={!selected.length}
              onClick={() => changeQuery({ ...DEFAULT_BENEFICIARY_QUERY, selectedOnly: true })}
            >
              Show selected households
            </button>
            <button
              className="min-h-9 text-xs text-ink-muted underline underline-offset-4 disabled:text-ink-subtle"
              disabled={!selected.length}
              onClick={() => onSelectionChange(EMPTY_ID_SET)}
            >
              Clear all selections
            </button>
            {selectedOnPage > 0 && (
              <button
                className="min-h-9 text-xs text-ink-muted underline underline-offset-4"
                onClick={deselectPage}
              >
                Deselect this page
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </aside>
      <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface-raised">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface-muted px-4 py-2">
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input
              ref={pageCheckbox}
              type="checkbox"
              checked={allPageSelected}
              disabled={eligiblePage.length === 0}
              onChange={(event) =>
                event.target.checked
                  ? onSelectionChange(selectEligibleIds(selectedIds, eligiblePage, assignedSet))
                  : deselectPage()
              }
              className="size-5 shrink-0 accent-primary"
            />
            Select all eligible on this page ({eligiblePage.length})
          </label>
          <Button
            variant="ghost"
            disabled={newMatchingSelections === 0}
            aria-describedby={`${prefix}-bulk-count`}
            className="h-auto min-h-11 whitespace-normal py-2 text-left"
            onClick={() =>
              onSelectionChange(selectEligibleIds(selectedIds, eligibleMatches, assignedSet))
            }
          >
            Select all eligible matching results ({eligibleMatches.length})
          </Button>
          <p id={`${prefix}-bulk-count`} className="w-full pb-1 text-xs text-ink-muted">
            Across all pages: {eligibleMatches.length} eligible matches · {newMatchingSelections}{" "}
            new selections. Unavailable households are excluded.
          </p>
        </div>
        {matches.length > 0 && eligibleMatches.length === 0 && (
          <p role="status" className="border-b border-line px-4 py-3 text-sm text-ink-muted">
            No eligible households in these results.
          </p>
        )}
        {matches.length === 0 ? (
          <EmptyState
            icon="rounds"
            title="No households match"
            description="Try another search or clear the filters."
            actions={
              <Button variant="secondary" onClick={() => changeQuery(DEFAULT_BENEFICIARY_QUERY)}>
                Show all households
              </Button>
            }
          />
        ) : (
          <ul aria-label="Household results" className="divide-y divide-line">
            {result.rows.map((candidate, rowIndex) => {
              const id = `${prefix}-row-${rowIndex}`;
              const reason = assignmentUnavailableReason(candidate, assignedSet);
              const note =
                reason ??
                (candidate.pendingDuplicateReview
                  ? "Eligible. Pending duplicate review does not block this active household."
                  : "Eligible for assignment.");
              return (
                <li key={candidate.id} className="flex min-w-0 items-start gap-3 px-4 py-3">
                  <input
                    id={id}
                    type="checkbox"
                    checked={eligibleSelectedIds.has(candidate.id)}
                    disabled={Boolean(reason)}
                    aria-describedby={`${id}-reason`}
                    onChange={(event) =>
                      event.target.checked
                        ? onSelectionChange(
                            selectEligibleIds(selectedIds, [candidate], assignedSet),
                          )
                        : remove(candidate.id)
                    }
                    className="mt-1 size-5 shrink-0 accent-primary"
                  />
                  <div className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,12rem)] sm:items-center sm:gap-4">
                    <div className="min-w-0">
                      <label
                        htmlFor={id}
                        className="block break-words text-sm font-semibold text-ink"
                      >
                        {candidate.family_name}
                      </label>
                      <p className="mt-1 break-words text-xs text-ink-subtle">{candidate.id}</p>
                    </div>
                    <p className="break-words text-sm text-ink-muted">{candidate.area}</p>
                    <p
                      id={`${id}-reason`}
                      className={
                        reason || candidate.pendingDuplicateReview
                          ? "break-words text-xs text-ink-muted"
                          : "sr-only"
                      }
                    >
                      {note}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="px-4 pb-4">
          <AssignmentPagination
            {...result}
            onPageChange={setPage}
            pageSize={pageSize}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      </div>
    </div>
  );
}
