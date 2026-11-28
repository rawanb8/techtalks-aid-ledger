import { useId } from "react";
import { Button } from "../../../components/ui/Button";

export const assignmentSelectClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink";

interface AssignmentPaginationProps {
  page: number;
  pageCount: number;
  start: number;
  end: number;
  total: number;
  onPageChange: (page: number) => void;
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  label?: string;
}

export function AssignmentPagination({
  page,
  pageCount,
  start,
  end,
  total,
  onPageChange,
  pageSize,
  onPageSizeChange,
  label = "Household results",
}: AssignmentPaginationProps) {
  const id = useId();
  return (
    <nav aria-label={`${label} pagination`} className="mt-5 space-y-3 border-t border-line pt-4">
      <p role="status" className="text-sm text-ink-muted">
        Showing {start}–{end} of {total} households
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-2">
            <label htmlFor={id} className="text-sm text-ink-muted">
              Households per page
            </label>
            <select
              id={id}
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              className={`${assignmentSelectClass} w-auto`}
            >
              {[25, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
        )}
        <span className="text-sm text-ink-muted">
          Page {page} of {pageCount}
        </span>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Previous
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={page >= pageCount}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </nav>
  );
}
