// Synthetic legacy workflow fixture. Production uses protected API-05.
"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { ActionLink } from "../../src/components/ui/ActionLink";
import { Button } from "../../src/components/ui/Button";
import { PageHeader } from "../../src/components/ui/PageHeader";
import { ROUTES, distributionStepHref } from "../../src/config/routes";
import { assignmentUnavailableReason } from "../../src/features/distributions/assignment-preview";
import { formatDistributionDate } from "../../src/features/distributions/content";
import { validateDistribution } from "../../src/features/distributions/distribution-validation";
import { useDistributionSession } from "../../src/features/distributions/distribution-session";
import { DistributionFrame } from "../../src/features/distributions/components/DistributionFrame";
import { DistributionForm } from "../../src/features/distributions/components/DistributionForm";
import { HouseholdPicker } from "../../src/features/distributions/components/HouseholdPicker";
import { SelectedHouseholds } from "../../src/features/distributions/components/SelectedHouseholds";

export type CreationStep = "details" | "households" | "review";
// A new draft also resets validation and picker controls retained by Next.js Activity.
export function DistributionCreation({ step: requestedStep }: { step: CreationStep }) {
  const { state } = useDistributionSession();
  return <CreationWorkspace key={state.draftRevision} step={requestedStep} />;
}
function CreationWorkspace({ step: requestedStep }: { step: CreationStep }) {
  const { state, dispatch, beneficiaries } = useDistributionSession();
  const router = useRouter();
  const { draft } = state;
  const valid = validateDistribution(draft.fields);
  // A stale history entry or a direct review URL cannot skip required details.
  const step = valid.valid ? requestedStep : "details";
  const selectedIds = useMemo(() => new Set(draft.selectedIds), [draft.selectedIds]);
  const selected = useMemo(
    () =>
      beneficiaries.filter(
        (record) => selectedIds.has(record.id) && !assignmentUnavailableReason(record, new Set()),
      ),
    [beneficiaries, selectedIds],
  );
  const progress: CreationStep[] = ["details", "households", "review"];
  const labels = { details: "Round details", households: "Households", review: "Review" };
  function cancel() {
    dispatch({ type: "discard" });
    router.replace(ROUTES.distributions);
  }
  function remove(id: string) {
    dispatch({
      type: "draft",
      draft: { ...draft, selectedIds: draft.selectedIds.filter((value) => value !== id) },
    });
  }
  function create() {
    if (!valid.valid) return;
    dispatch({
      type: "create",
      id: `demo-round-${crypto.randomUUID()}`,
      candidates: beneficiaries,
    });
    router.replace(ROUTES.distributions);
  }
  // Keep an expired/deep history URL from turning into a later step as the user types.
  if (!valid.valid && requestedStep !== "details") {
    return (
      <DistributionFrame feedback={false}>
        <PageHeader
          title="Complete round details"
          description="Enter a valid round name and date to continue planning."
        />
        <ActionLink href={distributionStepHref("details")}>Enter round details</ActionLink>
      </DistributionFrame>
    );
  }
  return (
    <DistributionFrame feedback={false}>
      <PageHeader
        title="Create distribution round"
        description={
          step === "details"
            ? "Start with a name and scheduled date."
            : step === "households"
              ? draft.fields.name
              : undefined
        }
        className="mb-5 [&>div]:min-w-0 [&_h1]:text-3xl [&_h1]:[overflow-wrap:anywhere] [&_p]:[overflow-wrap:anywhere]"
      />
      <nav aria-label="Distribution planning steps" className="mb-6 border-b border-line">
        <ol className="grid grid-cols-3 gap-2 sm:max-w-xl sm:gap-6">
          {progress.map((item, index) => (
            <li
              key={item}
              className={`border-b-2 pb-3 text-sm ${step === item ? "border-primary font-semibold text-primary" : "border-transparent text-ink-muted"}`}
            >
              {item === "details" || valid.valid ? (
                <Link
                  className="flex min-h-11 items-center gap-1.5 text-xs sm:text-sm"
                  href={distributionStepHref(item)}
                  aria-current={step === item ? "step" : undefined}
                >
                  <span className="tabular-nums">{index + 1}.</span>
                  {labels[item]}
                </Link>
              ) : (
                <span className="inline-flex min-h-11 items-center text-xs sm:text-sm">
                  {index + 1}. {labels[item]}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {step === "details" ? (
        <DistributionForm
          fields={draft.fields}
          onChange={(fields) => dispatch({ type: "draft", draft: { ...draft, fields } })}
          onContinue={(fields) => {
            dispatch({ type: "draft", draft: { ...draft, fields } });
            router.push(distributionStepHref("households"));
          }}
          onCancel={cancel}
        />
      ) : step === "households" ? (
        <>
          <p className="mb-4 text-sm text-ink-muted">
            {formatDistributionDate(draft.fields.distribution_date)} · Select households now or
            continue with none.
          </p>
          <HouseholdPicker
            beneficiaries={beneficiaries}
            assignedIds={[]}
            selectedIds={selectedIds}
            onSelectionChange={(ids) =>
              dispatch({ type: "draft", draft: { ...draft, selectedIds: [...ids] } })
            }
            actions={
              <>
                <Button size="sm" variant="ghost" onClick={cancel}>
                  Cancel
                </Button>
                <ActionLink size="sm" href={distributionStepHref("details")} variant="secondary">
                  Back
                </ActionLink>
                <ActionLink href={distributionStepHref("review")}>Review distribution</ActionLink>
              </>
            }
          />
        </>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-y border-line py-4">
            <dl className="grid min-w-0 gap-4 sm:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">Round name</dt>
                <dd className="mt-1 [overflow-wrap:anywhere] text-sm font-semibold">
                  {valid.valid ? valid.payload.name : draft.fields.name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Scheduled date</dt>
                <dd className="mt-1 text-sm font-semibold">
                  {formatDistributionDate(draft.fields.distribution_date)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Households</dt>
                <dd className="mt-1 text-sm font-semibold">{selected.length}</dd>
              </div>
            </dl>
            <ActionLink href={distributionStepHref("details")} variant="ghost" size="sm">
              Edit round details
            </ActionLink>
          </div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Selected households</h2>
            <ActionLink href={distributionStepHref("households")} variant="ghost" size="sm">
              Edit selection
            </ActionLink>
          </div>
          {selected.length ? (
            <SelectedHouseholds records={selected} onRemove={remove} />
          ) : (
            <p className="py-6 text-sm text-ink-muted">
              No households selected. You can assign eligible households after creating this round.
            </p>
          )}
          <p className="mt-4 text-sm text-ink-muted">
            This round will start as planned. Assigned households will have pending pickups.
          </p>
          <div className="sticky bottom-0 mt-5 grid grid-cols-2 items-center gap-3 border-t border-line bg-canvas py-3 sm:flex sm:justify-between">
            <ActionLink
              href={distributionStepHref("households")}
              variant="secondary"
              className="justify-self-start"
            >
              Back
            </ActionLink>
            <Button variant="ghost" onClick={cancel} className="justify-self-end sm:ml-auto">
              Cancel
            </Button>
            <Button className="col-span-2 sm:w-auto" onClick={create}>
              Create distribution round
            </Button>
          </div>
        </>
      )}
    </DistributionFrame>
  );
}
