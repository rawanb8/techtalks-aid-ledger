import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { PageHeader } from "../../../components/ui/PageHeader";
import type {
  AssignmentFeedback,
  AssignmentErrorCode,
  RejectedHousehold,
} from "../assignment-submission";
import { formatDistributionDate } from "../content";
import type { DemoBeneficiary, DistributionRoundPreview } from "../types";
import { SelectedHouseholds } from "./SelectedHouseholds";

const errorMessages: Record<AssignmentErrorCode, string> = {
  INVALID_INPUT: "Review the selected households and try again.",
  SIGN_IN_REQUIRED: "Your session has expired. Please sign in again.",
  FORBIDDEN: "You do not have permission to assign households.",
  ROUND_NOT_FOUND: "This distribution round no longer exists.",
  METHOD_NOT_ALLOWED: "This assignment operation is unavailable.",
  ROUND_NOT_ASSIGNABLE: "This round no longer accepts household assignments.",
  HOUSEHOLDS_NOT_ELIGIBLE: "Some households are not eligible. No new assignments were saved.",
  PICKUP_HISTORY_PROTECTED: "This operation would affect protected pickup history.",
  IDEMPOTENCY_KEY_REUSED: "The request conflicts with an earlier operation. Review the round.",
  PAYLOAD_TOO_LARGE: "Too many households were submitted. Reduce your selection.",
  RATE_LIMITED: "Too many requests. Wait before trying again.",
  INTERNAL: "The assignment outcome could not be verified.",
  SERVICE_UNAVAILABLE: "The service is temporarily unavailable.",
};

const rejectionReasons: Record<RejectedHousehold["reason"], string> = {
  not_found: "Household no longer exists",
  household_inactive: "Household is inactive",
  household_duplicate: "Household is marked as a duplicate",
  pickup_exists: "Completed pickup history is protected",
};

export function AssignmentReview({
  round,
  selected,
  onBack,
  onRemove,
  onConfirm,
  onCancel,
  feedback,
  onReconcile,
  reconciling = false,
  canConfirm = true,
}: {
  round: DistributionRoundPreview;
  selected: readonly DemoBeneficiary[];
  onBack: () => void;
  onRemove: (id: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  feedback?: AssignmentFeedback;
  onReconcile?: () => void;
  reconciling?: boolean;
  canConfirm?: boolean;
}) {
  const pending = feedback?.status === "submitting" || reconciling;
  const uncertain = feedback?.status === "uncertain";

  const needsReview = uncertain || (feedback?.status === "failed" && !feedback.canRetry);

  const retry = feedback?.status === "failed" && feedback.canRetry;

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
            <Alert tone="success">
              {feedback.accepted} household assignments confirmed. Existing assignments remain
              unchanged.
            </Alert>
          )}

          {feedback.status === "failed" && (
            <Alert tone="danger">
              <p>{errorMessages[feedback.code]}</p>

              <p className="mt-1">Your selection is still available.</p>

              {feedback.rejectedHouseholds.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {feedback.rejectedHouseholds.map((household) => {
                    const record = selected.find((item) => item.id === household.beneficiaryId);

                    return (
                      <li key={household.beneficiaryId}>
                        <strong>{record?.family_name ?? "Selected household"}</strong>:{" "}
                        {rejectionReasons[household.reason]}
                      </li>
                    );
                  })}
                </ul>
              )}

              {!feedback.canRetry && (
                <p className="mt-2">
                  Review the selection or return to the round before submitting again.
                </p>
              )}
            </Alert>
          )}

          {feedback.status === "uncertain" && (
            <Alert tone="danger">
              The assignment outcome is unknown. Return to the round and check stored assignments
              before trying again. Do not repeat the request until its outcome has been reconciled.
            </Alert>
          )}
        </div>
      )}

      <SelectedHouseholds records={selected} onRemove={onRemove} disabled={pending || uncertain} />
      {!canConfirm && (
        <Alert tone="warning">
          Some selected households are no longer eligible. Remove them or check stored assignments
          before continuing.
        </Alert>
      )}

      <div className="sticky bottom-0 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-canvas py-3">
        <Button variant="secondary" disabled={pending || uncertain} onClick={onBack}>
          Back to selection
        </Button>

        <div className="flex flex-wrap gap-2">
          {onReconcile && needsReview && (
            <Button disabled={pending} variant="secondary" onClick={onReconcile}>
              {reconciling ? "Checking stored assignments..." : "Check stored assignments"}
            </Button>
          )}
          <Button variant="ghost" disabled={pending} onClick={onCancel}>
            {uncertain ? "Return to round" : "Cancel"}
          </Button>

          <Button
            disabled={!selected.length || pending || needsReview || !canConfirm}
            onClick={onConfirm}
          >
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
