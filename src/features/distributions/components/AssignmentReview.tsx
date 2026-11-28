import { Button } from "../../../components/ui/Button";
import { PageHeader } from "../../../components/ui/PageHeader";
import { formatDistributionDate } from "../content";
import type { DemoBeneficiary, DistributionRoundPreview } from "../types";
import { SelectedHouseholds } from "./SelectedHouseholds";

export function AssignmentReview({
  round,
  selected,
  onBack,
  onRemove,
  onConfirm,
  onCancel,
}: {
  round: DistributionRoundPreview;
  selected: readonly DemoBeneficiary[];
  onBack: () => void;
  onRemove: (id: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <>
      <PageHeader
        title="Review assignments"
        description={round.name}
        meta={formatDistributionDate(round.distribution_date)}
        className="mb-6 [&>div]:min-w-0 [&_h1]:break-words [&_h1]:text-3xl [&_p]:break-words"
      />
      <div className="mb-5 border-y border-line py-4">
        <p className="font-semibold text-ink">{selected.length} households to assign</p>
        <p className="mt-1 text-sm text-ink-muted">
          Each new assignment starts with a pending pickup. Existing pickup history is preserved.
        </p>
      </div>
      <SelectedHouseholds records={selected} onRemove={onRemove} />
      <div className="sticky bottom-0 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-canvas py-3">
        <Button variant="secondary" onClick={onBack}>
          Back to selection
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={!selected.length} onClick={onConfirm}>
            Confirm assignments
          </Button>
        </div>
      </div>
    </>
  );
}
