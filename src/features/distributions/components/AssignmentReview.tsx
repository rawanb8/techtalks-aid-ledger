import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { PageHeader } from "../../../components/ui/PageHeader";
import type { AssignmentFeedback } from "../assignment-submission";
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
  feedback,
}: {
  round: DistributionRoundPreview;
  selected: readonly DemoBeneficiary[];
  onBack: () => void;
  onRemove: (id: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  feedback?: AssignmentFeedback;
}) {
  const pending = feedback?.status === "submitting";
  const needsReview =
    feedback?.status === "uncertain" ||
    (feedback?.status === "result" && feedback.rejected > 0 && !feedback.canRetry) ||
    (feedback?.status === "failed" && !feedback.canRetry);
  const retry =
    (feedback?.status === "result" && feedback.rejected > 0 && feedback.canRetry) ||
    (feedback?.status === "failed" && feedback.canRetry);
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
      {feedback && feedback.status !== "idle" && (
        <div className="mb-4 space-y-3">
          {feedback.status === "submitting" && (
            <Alert>Submitting assignments. Keep this page open.</Alert>
          )}
          {feedback.status === "result" && (
            <Alert tone={feedback.rejected ? "warning" : "success"}>
              {feedback.accepted} confirmed. {feedback.rejected} rejected.
              {feedback.rejected > 0 &&
                (feedback.canRetry
                  ? " Rejected households remain selected. Review them or retry."
                  : " Rejected households remain selected. Review the selection before submitting again.")}
            </Alert>
          )}
          {feedback.status === "failed" && (
            <Alert tone="danger">
              {feedback.canRetry
                ? "Assignments could not be saved. Your selection is still available. Try again."
                : "The assignment request was rejected. Review the selection and the round status."}
            </Alert>
          )}
          {feedback.status === "uncertain" && (
            <Alert tone="danger">
              The assignment outcome is unknown. Return to the round and check stored assignments
              before trying again.
            </Alert>
          )}
        </div>
      )}
      <SelectedHouseholds records={selected} onRemove={onRemove} disabled={pending} />
      <div className="sticky bottom-0 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-canvas py-3">
        <Button variant="secondary" disabled={pending} onClick={onBack}>
          Back to selection
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={!selected.length || pending || needsReview} onClick={onConfirm}>
            {pending
              ? "Submitting assignments..."
              : retry
                ? "Retry assignments"
                : "Confirm assignments"}
          </Button>
        </div>
      </div>
    </>
  );
}
