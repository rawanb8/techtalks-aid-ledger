"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../components/ui/Button";
import { PageHeader } from "../../../components/ui/PageHeader";
import { assignmentUnavailableReason, canAssignBeneficiaries } from "../assignment-preview";
import { ASSIGNMENT_READ_ONLY_NOTICE, formatDistributionDate } from "../content";
import { MOCK_BENEFICIARIES } from "../mock-beneficiaries";
import type { DemoBeneficiary, DistributionRoundPreview } from "../types";
import { AssignmentReview } from "./AssignmentReview";
import { HouseholdPicker } from "./HouseholdPicker";

interface BeneficiaryAssignmentProps {
  round: DistributionRoundPreview;
  assignedIds: readonly string[];
  beneficiaries?: readonly DemoBeneficiary[];
  onConfirm: (ids: string[]) => void;
  onCancel: () => void;
}
export function BeneficiaryAssignment({
  round,
  assignedIds,
  beneficiaries = MOCK_BENEFICIARIES,
  onConfirm,
  onCancel,
}: BeneficiaryAssignmentProps) {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [step, setStep] = useState<"select" | "review">("select");
  const root = useRef<HTMLDivElement>(null);
  const previousStep = useRef(step);
  const editable = canAssignBeneficiaries(round.status);
  const selected = useMemo(() => {
    const assigned = new Set(assignedIds);
    return beneficiaries.filter(
      (record) => selectedIds.has(record.id) && !assignmentUnavailableReason(record, assigned),
    );
  }, [beneficiaries, selectedIds, assignedIds]);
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
    setSelectedIds((previous) => new Set([...previous].filter((value) => value !== id)));
  }
  return (
    <div ref={root}>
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
          onBack={() => setStep("select")}
          onRemove={remove}
          onConfirm={() => {
            if (editable && selected.length) {
              onConfirm(selected.map((record) => record.id));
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
          <HouseholdPicker
            beneficiaries={beneficiaries}
            assignedIds={assignedIds}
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
        </div>
      )}
    </div>
  );
}
