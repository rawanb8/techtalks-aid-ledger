import { useRef, useState } from "react";
import { Button } from "../../../components/ui/Button";
import { paginate } from "../beneficiary-query";
import type { DemoBeneficiary } from "../types";
import { AssignmentPagination } from "./AssignmentPagination";

/** Bounded review with individual removal and pagination only when needed. */
export function SelectedHouseholds({
  records,
  onRemove,
  disabled = false,
}: {
  records: readonly DemoBeneficiary[];
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  const [page, setPage] = useState(1);
  const region = useRef<HTMLElement>(null);
  const result = paginate(records, page, 25);
  return (
    <section ref={region} aria-label="Selected household list" tabIndex={-1}>
      {records.length === 0 ? (
        <p role="status" className="py-4 text-sm text-ink-muted">
          No households selected. Return to selection to choose households.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {result.rows.map((record) => (
            <li
              key={record.id}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="min-w-0 max-w-full">
                <p className="break-words text-sm font-semibold text-ink">{record.family_name}</p>
                <p className="break-words text-xs text-ink-muted">
                  {record.id} · {record.area}
                </p>
              </div>
              <Button
                disabled={disabled}
                size="sm"
                variant="ghost"
                aria-label={`Remove ${record.family_name} (${record.id})`}
                onClick={() => {
                  onRemove(record.id);
                  region.current?.focus();
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {result.pageCount > 1 && (
        <AssignmentPagination {...result} onPageChange={setPage} label="Selected households" />
      )}
    </section>
  );
}
