"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { LoadingState } from "../../../components/ui/LoadingState";
import { DEFAULT_BENEFICIARY_QUERY, type BeneficiaryQuery } from "../beneficiary-query";
import type { AssignmentCandidate, AssignmentCandidateAdapter } from "../assignment-candidates";
import { useAssignmentCandidates } from "../use-assignment-candidates";
import { AssignmentPagination } from "./AssignmentPagination";
import { BeneficiaryFilters } from "./BeneficiaryFilters";
import { DistributionReadFailure } from "./DistributionReadFailure";

export function LiveHouseholdPicker({
  roundId,
  selectedIds,
  onSelectionChange,
  onRecords,
  actions,
  adapter,
}: {
  roundId: string;
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (ids: ReadonlySet<string>) => void;
  onRecords: (records: AssignmentCandidate[]) => void;
  actions: ReactNode;
  adapter: AssignmentCandidateAdapter;
}) {
  const [query, setQuery] = useState<BeneficiaryQuery>(DEFAULT_BENEFICIARY_QUERY);
  const [page, setPage] = useState(1),
    [size, setSize] = useState(25);
  const selectedKey = query.selectedOnly ? JSON.stringify([...selectedIds].sort()) : "[]";
  const result = useAssignmentCandidates(roundId, query, page, size, selectedKey, adapter);
  const data = "data" in result ? result.data : undefined;
  const [bulkLoading, setBulkLoading] = useState(false),
    [bulkError, setBulkError] = useState("");
  const bulk = useRef<AbortController | null>(null);
  const pageCheckbox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (data) onRecords(data.items);
  }, [data, onRecords]);
  useEffect(
    () => () => {
      bulk.current?.abort();
    },
    [query, adapter, roundId],
  );
  const eligiblePage = data?.items.filter((record) => record.eligible) ?? [];
  const allChecked =
    eligiblePage.length > 0 && eligiblePage.every((record) => selectedIds.has(record.id));
  const someChecked = eligiblePage.some((record) => selectedIds.has(record.id));
  useEffect(() => {
    if (pageCheckbox.current) pageCheckbox.current.indeterminate = someChecked && !allChecked;
  }, [someChecked, allChecked]);
  function changeQuery(next: BeneficiaryQuery) {
    setQuery(next);
    setPage(1);
    setBulkError("");
  }
  function add(records: AssignmentCandidate[]) {
    const next = new Set(selectedIds);
    records.forEach((record) => {
      if (record.eligible) next.add(record.id);
    });
    if (next.size > 1000) {
      setBulkError("Select at most 1,000 households. No selections were added.");
      return;
    }
    onSelectionChange(next);
  }
  async function selectMatching() {
    if (bulk.current && !bulk.current.signal.aborted) return;
    const controller = new AbortController();
    bulk.current = controller;
    setBulkLoading(true);
    setBulkError("");
    try {
      const records = new Map<string, AssignmentCandidate>();
      const bulkQuery = { ...query, eligibility: "eligible" as const };
      let last = 1;
      for (let current = 1; current <= last; current++) {
        const response = await adapter.read(
          roundId,
          bulkQuery,
          current,
          100,
          [...selectedIds],
          controller.signal,
        );
        if (response.total > 1000 || response.pageCount > 10) throw new Error("Selection limit");
        last = response.pageCount;
        response.items.forEach((record) => {
          if (record.eligible) records.set(record.id, record);
        });
      }
      if (controller.signal.aborted) return;
      const next = new Set([...selectedIds, ...records.keys()]);
      if (next.size > 1000) throw new Error("Selection limit");
      onRecords([...records.values()]);
      onSelectionChange(next);
    } catch {
      if (!controller.signal.aborted)
        setBulkError(
          "Matching households could not be selected within the 1,000-household limit. Refresh the results or select individual pages. Your previous selection is unchanged.",
        );
    } finally {
      if (bulk.current === controller) {
        bulk.current = null;
        setBulkLoading(false);
      }
    }
  }
  return (
    <div className="min-w-0">
      <fieldset disabled={bulkLoading} className="min-w-0">
        <BeneficiaryFilters
          query={query}
          areas={data?.areas ?? []}
          hasTimestamps
          onChange={changeQuery}
          onClear={() => changeQuery(DEFAULT_BENEFICIARY_QUERY)}
        />
        <aside
          aria-label="Selection summary"
          className="sticky top-16 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 border-y border-line-strong bg-canvas py-3"
        >
          <div>
            <p role="status" aria-live="polite" className="text-sm font-semibold">
              {selectedIds.size} households selected
            </p>
            <Button
              variant="ghost"
              size="sm"
              disabled={!selectedIds.size}
              onClick={() => changeQuery({ ...DEFAULT_BENEFICIARY_QUERY, selectedOnly: true })}
            >
              Show selected households
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!selectedIds.size}
              onClick={() => onSelectionChange(new Set())}
            >
              Clear all selections
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </aside>
        {bulkError && <Alert tone="danger">{bulkError}</Alert>}
        {result.status === "loading" ? (
          <LoadingState layout="content" />
        ) : result.status === "error" ? (
          <DistributionReadFailure message={result.error.message} onRetry={result.retry} />
        ) : (
          data && (
            <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface-raised">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-muted px-4 py-3">
                <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                  <input
                    ref={pageCheckbox}
                    type="checkbox"
                    checked={allChecked}
                    disabled={!eligiblePage.length}
                    onChange={(event) => {
                      if (event.target.checked) add(eligiblePage);
                      else {
                        const ids = new Set(eligiblePage.map((record) => record.id));
                        onSelectionChange(new Set([...selectedIds].filter((id) => !ids.has(id))));
                      }
                    }}
                    className="size-5 accent-primary"
                  />
                  Select all eligible on this page ({eligiblePage.length})
                </label>
                <Button
                  variant="ghost"
                  disabled={
                    !data.eligibleTotal || data.eligibleTotal > 1000 || selectedIds.size >= 1000
                  }
                  className="h-auto min-h-11 whitespace-normal py-2 text-left"
                  onClick={() => void selectMatching()}
                >
                  Select all eligible matching results ({data.eligibleTotal})
                </Button>
                <p className="w-full text-xs text-ink-muted">
                  Across all pages: {data.eligibleTotal} eligible matches. Selection is limited to
                  1,000 households.
                </p>
              </div>
              {data.items.length === 0 ? (
                <p role="status" className="p-4 text-sm">
                  No households match. Try another search or clear the filters.
                </p>
              ) : (
                <ul aria-label="Household results" className="divide-y divide-line">
                  {data.items.map((record) => (
                    <li key={record.id} className="flex min-w-0 items-start gap-3 px-4 py-3">
                      <label className="flex min-w-0 flex-1 items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          aria-label={record.family_name}
                          checked={selectedIds.has(record.id)}
                          disabled={
                            (!record.eligible || selectedIds.size >= 1000) &&
                            !selectedIds.has(record.id)
                          }
                          aria-describedby={`candidate-${record.id}-details candidate-${record.id}-reason`}
                          onChange={(event) => {
                            if (event.target.checked) add([record]);
                            else
                              onSelectionChange(
                                new Set([...selectedIds].filter((id) => id !== record.id)),
                              );
                          }}
                          className="mt-1 size-5 shrink-0 accent-primary"
                        />
                        <span className="min-w-0 break-words">
                          <span className="block font-semibold">{record.family_name}</span>
                          <span
                            id={`candidate-${record.id}-details`}
                            className="mt-1 block text-xs text-ink-subtle"
                          >
                            {record.id} · {record.area}
                          </span>
                        </span>
                      </label>
                      <p
                        id={`candidate-${record.id}-reason`}
                        className="max-w-[45%] break-words text-xs text-ink-muted"
                      >
                        {record.assignedToRound
                          ? "Already assigned to this round"
                          : record.status === "inactive"
                            ? "Inactive household"
                            : record.status === "duplicate"
                              ? "Confirmed duplicate"
                              : record.pendingDuplicateReview
                                ? "Eligible. Pending duplicate review does not block this active household."
                                : "Eligible for assignment"}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="px-4 pb-4">
                <AssignmentPagination
                  page={data.page}
                  pageCount={data.pageCount}
                  total={data.total}
                  start={data.total ? (data.page - 1) * data.pageSize + 1 : 0}
                  end={(data.page - 1) * data.pageSize + data.items.length}
                  pageSize={size}
                  onPageChange={setPage}
                  onPageSizeChange={(next) => {
                    setSize(next);
                    setPage(1);
                  }}
                />
              </div>
            </div>
          )
        )}
      </fieldset>
      {bulkLoading && (
        <Alert>
          Selecting matching households. Your previous selection is retained until the read
          completes.
        </Alert>
      )}
    </div>
  );
}
