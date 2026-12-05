"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { PageHeader } from "../../../components/ui/PageHeader";
import { assignmentUnavailableReason, canAssignBeneficiaries } from "../assignment-preview";
import { ASSIGNMENT_READ_ONLY_NOTICE, formatDistributionDate } from "../content";
import { MOCK_BENEFICIARIES } from "../mock-beneficiaries";
import type { DemoBeneficiary, DistributionRoundPreview } from "../types";
import { useAssignmentSubmission, type SubmitAssignments } from "../assignment-submission";
import { AssignmentReview } from "./AssignmentReview";
import { HouseholdPicker } from "./HouseholdPicker";

type SharedProps = {
  round: DistributionRoundPreview;
  assignedIds: readonly string[];
<<<<<<< HEAD
  beneficiaries?: readonly DemoBeneficiary[];
  renderPicker?: (props: {
    selectedIds: ReadonlySet<string>;
    onSelectionChange: (ids: ReadonlySet<string>) => void;
    actions: ReactNode;
  }) => ReactNode;
  onReconcile?: (ids: readonly string[]) => Promise<{ assignedIds: string[] }>;

=======
>>>>>>> origin/main
  onCancel: () => void;
};

type SubmitProps =
  | { onConfirm: (ids: string[]) => void; submitAssignments?: never }
<<<<<<< HEAD
  | { onConfirm?: never; submitAssignments: SubmitAssignments }
);
export function BeneficiaryAssignment({
  round,
  assignedIds,
  beneficiaries = MOCK_BENEFICIARIES,
  onConfirm,
  submitAssignments,
  onCancel,
  renderPicker,
  onReconcile,
}: BeneficiaryAssignmentProps) {
  const [reconciling, setReconciling] = useState(false);
  const [reconciliationError, setReconciliationError] = useState(false);
  const reconcileLock = useRef(false);
=======
  | { onConfirm?: never; submitAssignments: SubmitAssignments };
type DataProps =
  | { mode?: "preview"; beneficiaries?: readonly DemoBeneficiary[]; onRefresh?: never }
  | {
      mode: "authoritative";
      beneficiaries: readonly DemoBeneficiary[];
      membershipIds: readonly string[];
      membershipComplete: true;
      onRefresh: () => void;
    };
type BeneficiaryAssignmentProps = SharedProps & SubmitProps & DataProps;
function hasAuthoritativeData(
  props: BeneficiaryAssignmentProps,
): props is SharedProps & SubmitProps & Extract<DataProps, { mode: "authoritative" }> {
  return props.mode === "authoritative";
}

export function BeneficiaryAssignment(props: BeneficiaryAssignmentProps) {
  const { round, assignedIds, beneficiaries, onConfirm, submitAssignments, onCancel } = props;
  const mode = props.mode ?? "preview";
  const membershipIds = useMemo(
    () => (hasAuthoritativeData(props) ? props.membershipIds : []),
    [props],
  );
  const membershipComplete = hasAuthoritativeData(props) && props.membershipComplete;
  const candidates = useMemo(
    () => beneficiaries ?? (mode === "preview" ? MOCK_BENEFICIARIES : []),
    [beneficiaries, mode],
  );
>>>>>>> origin/main
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const onAccepted = (accepted: ReadonlySet<string>) => {
    setSelectedIds((current) => new Set([...current].filter((id) => !accepted.has(id))));
    if (hasAuthoritativeData(props)) props.onRefresh();
  };
  const submission = useAssignmentSubmission(submitAssignments, onAccepted);
  const unavailableIds = useMemo(
    () => [
      ...assignedIds,
      ...(mode === "authoritative" && membershipComplete ? membershipIds : []),
      ...submission.confirmedIds,
    ],
    [assignedIds, membershipComplete, membershipIds, mode, submission.confirmedIds],
  );
  const [step, setStep] = useState<"select" | "review">("select");
  const root = useRef<HTMLDivElement>(null);
  const previousStep = useRef(step);
  const editable = canAssignBeneficiaries(round.status);
  const selected = useMemo(() => {
    const assigned = new Set(unavailableIds);
<<<<<<< HEAD
    return beneficiaries.filter(
      (record) =>
        selectedIds.has(record.id) &&
        (Boolean(renderPicker) || !assignmentUnavailableReason(record, assigned)),
    );
  }, [beneficiaries, selectedIds, unavailableIds, renderPicker]);
=======
    return candidates.filter(
      (record) => selectedIds.has(record.id) && !assignmentUnavailableReason(record, assigned),
    );
  }, [candidates, selectedIds, unavailableIds]);
>>>>>>> origin/main
  useEffect(() => {
    const heading = root.current?.querySelector("h1");
    if (step === "review" || previousStep.current === step) {
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    } else {
      const button = root.current?.querySelector<HTMLButtonElement>("[data-review-assignments]");
      if (button && !button.disabled) button.focus();
      else root.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    }
    previousStep.current = step;
  }, [step]);
  function remove(id: string) {
    submission.editSelection();
    setSelectedIds((previous) => new Set([...previous].filter((value) => value !== id)));
  }
  async function reconcile() {
    if (!onReconcile || reconcileLock.current) return;
    reconcileLock.current = true;
    setReconciling(true);
    setReconciliationError(false);
    try {
      const result = await onReconcile([...selectedIds]);
      submission.reconciled(result.assignedIds);
      setStep("select");
    } catch {
      setReconciliationError(true);
    } finally {
      reconcileLock.current = false;
      setReconciling(false);
    }
  }
  const actions = (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setSelectedIds(new Set());
          onCancel();
        }}
      >
        Back to round
      </Button>
      <Button data-review-assignments disabled={!selected.length} onClick={() => setStep("review")}>
        Review assignments
      </Button>
    </>
  );
  return (
    <div ref={root}>
      {reconciliationError && (
        <Alert tone="danger">
          Stored assignments could not be checked. The outcome remains unknown. Try checking again
          before submitting.
        </Alert>
      )}
      {!editable ? (
        <>
          <PageHeader title="Assign beneficiaries" description={round.name} />
          <p className="mb-4 text-sm text-ink-muted">{ASSIGNMENT_READ_ONLY_NOTICE}</p>
          <Button variant="secondary" onClick={onCancel}>
            Back to round
          </Button>
        </>
      ) : step === "review" ? (
        <AssignmentReview
          round={round}
          selected={selected}
          feedback={submission.feedback}
          reconciling={reconciling}
          onReconcile={onReconcile ? () => void reconcile() : undefined}
          canConfirm={
            !renderPicker ||
            selected.every(
              (record) => record.status === "active" && !unavailableIds.includes(record.id),
            )
          }
          onBack={() => {
            submission.editSelection();
            setStep("select");
          }}
          onRemove={remove}
          onConfirm={() => {
            if (editable && selected.length) {
              const ids = selected.map((record) => record.id);
              if (submitAssignments) {
                void submission.submit(ids);
                return;
              }
              onConfirm?.(ids);
              setSelectedIds(new Set());
              setStep("select");
            }
          }}
          onCancel={() => {
            setSelectedIds(new Set());
            setStep("select");
            onCancel();
          }}
        />
      ) : null}
      {editable && (
        <div hidden={step !== "select"}>
          <PageHeader
            title="Assign beneficiaries"
            description={round.name}
            meta={`${formatDistributionDate(round.distribution_date)} · ${round.assigned} households already assigned`}
            className="mb-6 [&>div]:min-w-0 [&_h1]:break-words [&_h1]:text-3xl [&_p]:break-words"
          />
<<<<<<< HEAD
          {renderPicker ? (
            renderPicker({ selectedIds, onSelectionChange: setSelectedIds, actions })
          ) : (
            <HouseholdPicker
              beneficiaries={beneficiaries}
              assignedIds={unavailableIds}
              selectedIds={selectedIds}
              onSelectionChange={setSelectedIds}
              actions={actions}
            />
          )}
=======
          <HouseholdPicker
            beneficiaries={candidates}
            assignedIds={unavailableIds}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            actions={
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSelectedIds(new Set());
                    onCancel();
                  }}
                >
                  Back to round
                </Button>
                <Button
                  data-review-assignments
                  disabled={!selected.length}
                  onClick={() => setStep("review")}
                >
                  Review assignments
                </Button>
              </>
            }
          />
>>>>>>> origin/main
        </div>
      )}
    </div>
  );
}
