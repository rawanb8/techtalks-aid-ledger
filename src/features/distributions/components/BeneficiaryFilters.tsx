import { useId, type ReactNode } from "react";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/form/Input";
import { DEFAULT_BENEFICIARY_QUERY, type BeneficiaryQuery } from "../beneficiary-query";
import { assignmentSelectClass } from "./AssignmentPagination";

interface BeneficiaryFiltersProps {
  query: BeneficiaryQuery;
  areas: readonly string[];
  hasTimestamps: boolean;
  onChange: (query: BeneficiaryQuery) => void;
  onClear: () => void;
}
export function BeneficiaryFilters({
  query,
  areas,
  hasTimestamps,
  onChange,
  onClear,
}: BeneficiaryFiltersProps) {
  const prefix = useId();
  const filterCount = (["eligibility", "status", "duplicateReview", "assignment"] as const).filter(
    (field) => query[field] !== DEFAULT_BENEFICIARY_QUERY[field],
  ).length;
  const hasFilters = Boolean(
    query.search || query.area || filterCount || query.selectedOnly || query.sort !== "name-asc",
  );
  function select<K extends keyof BeneficiaryQuery>(field: K, label: string, options: ReactNode) {
    return (
      <div>
        <label htmlFor={`${prefix}-${field}`} className="mb-2 block text-sm font-semibold text-ink">
          {label}
        </label>
        <select
          id={`${prefix}-${field}`}
          className={assignmentSelectClass}
          value={String(query[field])}
          onChange={(event) => onChange({ ...query, [field]: event.target.value })}
        >
          {options}
        </select>
      </div>
    );
  }
  return (
    <div>
      <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_12rem_13rem]">
        <div className="min-w-0 sm:col-span-2 xl:col-span-1">
          <label htmlFor={`${prefix}-search`} className="mb-2 block text-sm font-semibold text-ink">
            Search households
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={`${prefix}-search`}
              type="search"
              placeholder="Name, record ID or area"
              value={query.search}
              onChange={(event) => onChange({ ...query, search: event.target.value })}
            />
            {query.search && (
              <Button variant="ghost" onClick={() => onChange({ ...query, search: "" })}>
                Clear search
              </Button>
            )}
          </div>
        </div>
        {select(
          "area",
          "Location",
          <>
            <option value="">All locations</option>
            {areas.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </>,
        )}
        {select(
          "sort",
          "Sort households",
          <>
            <option value="name-asc">Household name A–Z</option>
            <option value="name-desc">Household name Z–A</option>
            <option value="area-asc">Location A–Z</option>
            <option value="area-desc">Location Z–A</option>
            {hasTimestamps && (
              <>
                <option value="newest">Newest registrations</option>
                <option value="oldest">Oldest registrations</option>
              </>
            )}
          </>,
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <details className="min-w-28 flex-1">
          <summary className="w-fit cursor-pointer py-2 text-sm font-semibold text-primary">
            More filters{filterCount > 0 && ` (${filterCount})`}
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {select(
              "eligibility",
              "Eligibility",
              <>
                <option value="all">All households</option>
                <option value="eligible">Eligible</option>
                <option value="ineligible">Ineligible</option>
              </>,
            )}
            {select(
              "status",
              "Household status",
              <>
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="duplicate">Confirmed duplicate</option>
              </>,
            )}
            {select(
              "duplicateReview",
              "Duplicate review",
              <>
                <option value="all">All reviews</option>
                <option value="none">No pending or confirmed review</option>
                <option value="pending">Pending review</option>
                <option value="confirmed">Confirmed duplicate</option>
              </>,
            )}
            {select(
              "assignment",
              "Round assignment",
              <>
                <option value="all">All assignments</option>
                <option value="assigned">Already assigned</option>
                <option value="unassigned">Not yet assigned</option>
              </>,
            )}
          </div>
        </details>
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={query.selectedOnly}
            onChange={(event) => onChange({ ...query, selectedOnly: event.target.checked })}
            className="size-5 accent-primary"
          />
          Selected households only
        </label>
        {hasFilters && (
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}
