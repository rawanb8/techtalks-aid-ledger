"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LoadingState } from "../../../components/ui/LoadingState";
import { PageHeader } from "../../../components/ui/PageHeader";
import type { DistributionReadAdapter, DistributionSort } from "../distribution-read";
import { useDistributions } from "../use-distribution-reads";
import {
  DistributionListControls,
  DistributionListPagination,
  DistributionRoundTable,
  NoDistributionRounds,
  type RoundFilter,
} from "./DistributionList";
import { DistributionReadFailure } from "./DistributionReadFailure";

const initialQuery = {
  search: "",
  status: "all" as RoundFilter,
  sort: "date-desc" as DistributionSort,
  page: 1,
};

export function AuthoritativeDistributionList({
  adapter,
  actions,
}: {
  adapter?: DistributionReadAdapter;
  actions?: ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState(initialQuery);
  const term = search.trim();
  const settlingSearch = term !== query.search;
  const result = useDistributions(query, adapter);

  useEffect(() => {
    if (!settlingSearch) return;
    const timeout = window.setTimeout(() => {
      setQuery((previous) => ({ ...previous, search: term, page: 1 }));
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [term, settlingSearch]);

  const data = !settlingSearch && "data" in result ? result.data : undefined;
  const offset = data ? (data.page - 1) * data.pageSize : 0;
  return (
    <section className="min-w-0" aria-label="Distribution management">
      <PageHeader
        title="Distributions"
        description="Plan rounds and manage household pickups."
        actions={actions}
      />
      <DistributionListControls
        search={search}
        filter={query.status}
        sort={query.sort}
        onSearch={setSearch}
        onFilter={(status) =>
          setQuery((previous) => ({ ...previous, status, search: term, page: 1 }))
        }
        onSort={(sort) => setQuery((previous) => ({ ...previous, sort, search: term, page: 1 }))}
      />
      {settlingSearch || result.status === "loading" ? (
        <LoadingState layout="content" />
      ) : result.status === "error" ? (
        <DistributionReadFailure message={result.error.message} onRetry={result.retry} />
      ) : (
        data && (
          <>
            {data.total === 0 ? (
              <NoDistributionRounds
                filtered={Boolean(query.search || query.status !== "all")}
                onClear={() => {
                  setSearch("");
                  setQuery((previous) => ({ ...previous, search: "", status: "all", page: 1 }));
                }}
              />
            ) : (
              <DistributionRoundTable rows={data.rows} />
            )}
            <DistributionListPagination
              result={{
                ...data,
                start: data.rows.length ? offset + 1 : 0,
                end: data.rows.length ? offset + data.rows.length : 0,
              }}
              onPageChange={(page) => setQuery((previous) => ({ ...previous, page }))}
            />
          </>
        )
      )}
    </section>
  );
}
