"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ActionLink } from "../../../components/ui/ActionLink";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { LoadingState } from "../../../components/ui/LoadingState";
import { PageHeader } from "../../../components/ui/PageHeader";
import { ROUTES, distributionHref } from "../../../config/routes";
import { formatDistributionDate } from "../content";
import { useProtectedDistributionCreation } from "../distribution-creation-session";
import { DistributionForm } from "./DistributionForm";

const beirutDate = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Beirut",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function isPastDate(date: string) {
  const today = Object.fromEntries(
    beirutDate.formatToParts().map(({ type, value }) => [type, value]),
  );
  return date < `${today.year}-${today.month}-${today.day}`;
}

const blockedMessages = {
  reconcile:
    "A previous creation is unresolved. Reconcile it against stored rounds before starting another.",
  "key-conflict":
    "This creation key was already used with different details. Reconcile the earlier request before starting another.",
  session: "Your coordinator session could not be verified. Reopen the page after signing in.",
  storage:
    "The pending creation could not be saved or checked in this tab. Creation is blocked to prevent duplicates.",
};

const rejectedMessages: Record<string, string> = {
  INVALID_INPUT: "Review the round name and date before trying again.",
  SIGN_IN_REQUIRED: "Sign in as a coordinator before trying again.",
  FORBIDDEN: "Only coordinators can create distribution rounds.",
  RATE_LIMITED: "Wait before trying again. Your round details are still available.",
};

export function ProtectedDistributionCreation({ coordinatorId }: { coordinatorId: string }) {
  const creation = useProtectedDistributionCreation();
  const router = useRouter();
  const { fields, phase, review, edit, submit, startAnother, updateFields } = creation;
  const reviewAction = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (phase.status === "review") reviewAction.current?.querySelector("button")?.focus();
  }, [phase.status]);

  if (creation.coordinatorId !== coordinatorId) {
    return <Alert tone="danger">The current coordinator session could not be verified.</Alert>;
  }

  let content;
  switch (phase.status) {
    case "checking":
      content = <LoadingState layout="content" />;
      break;
    case "details":
      content = (
        <DistributionForm
          protectedCreation
          fields={fields}
          onChange={updateFields}
          onContinue={review}
          onCancel={() => {
            updateFields({ name: "", distribution_date: "" });
            router.replace(ROUTES.distributions);
          }}
        />
      );
      break;
    case "review":
    case "rejected": {
      const details = phase.status === "review" ? phase.payload : fields;
      content = (
        <>
          {phase.status === "rejected" && (
            <Alert tone="danger" title="Round creation was rejected">
              {rejectedMessages[phase.result.error.code] ??
                "Review the round details before trying again."}
              {!phase.markerCleared && (
                <p>
                  The pending marker could not be cleared. Reconcile before creating another round.
                </p>
              )}
            </Alert>
          )}
          <dl className="space-y-3 rounded-3xl border border-line bg-surface-raised p-6">
            <div>
              <dt className="text-xs text-ink-muted">Round name</dt>
              <dd className="[overflow-wrap:anywhere] font-semibold">{details.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Distribution date</dt>
              <dd>{formatDistributionDate(details.distribution_date)}</dd>
            </div>
          </dl>
          {isPastDate(details.distribution_date) && (
            <Alert tone="warning">The distribution date has already passed.</Alert>
          )}
          <div className="flex flex-wrap gap-3">
            {phase.status === "review" && (
              <span ref={reviewAction}>
                <Button onClick={() => void submit()}>Create empty round</Button>
              </span>
            )}
            {(phase.status === "review" || phase.markerCleared) && (
              <Button variant="secondary" onClick={edit}>
                Edit round details
              </Button>
            )}
          </div>
        </>
      );
      break;
    }
    case "submitting":
      content = (
        <Alert title="Creating the round">Wait for confirmation before submitting again.</Alert>
      );
      break;
    case "unknown":
      content = (
        <>
          <Alert tone="warning" title="Creation could not be confirmed">
            The round may already exist. Retry the same request to recover the result.
          </Alert>
          {phase.issue && (
            <Alert tone="danger" title="The original creation is still unresolved">
              {phase.issue.reason === "rejected"
                ? (rejectedMessages[phase.issue.error.code] ?? "The retry was rejected.")
                : blockedMessages[phase.issue.reason]}
            </Alert>
          )}
          <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">
            {phase.attempt.payload.name} ·{" "}
            {formatDistributionDate(phase.attempt.payload.distribution_date)}
          </p>
          <Button onClick={() => void submit()}>Retry same creation</Button>
        </>
      );
      break;
    case "blocked":
      content = (
        <Alert tone="danger" title="Creation blocked">
          {blockedMessages[phase.reason]}
        </Alert>
      );
      break;
    case "confirmed": {
      const { round, replayed } = phase.result.data;
      return (
        <section className="max-w-2xl space-y-4" aria-label="Distribution creation receipt">
          <PageHeader title="Distribution round created" />
          <Alert
            tone="success"
            title={replayed ? "Original creation confirmed" : "Creation confirmed"}
          >
            The round was created without households.
          </Alert>
          <dl className="space-y-3 rounded-3xl border border-line bg-surface-raised p-6">
            <div>
              <dt>Round name</dt>
              <dd className="[overflow-wrap:anywhere] font-semibold">{round.name}</dd>
            </div>
            <div>
              <dt>Distribution date</dt>
              <dd>{formatDistributionDate(round.distribution_date)}</dd>
            </div>
            <div>
              <dt>Round reference</dt>
              <dd className="break-all">{round.id}</dd>
            </div>
          </dl>
          <p className="text-sm text-ink-muted">
            The stored round can be opened at its authoritative detail route when enabled.
          </p>
          {!phase.markerCleared && (
            <Alert tone="warning">
              The pending marker could not be cleared. Reconcile before creating another round.
            </Alert>
          )}
          <div className="flex flex-wrap gap-3">
            <ActionLink href={distributionHref(round.id)} variant="secondary">
              View stored round
            </ActionLink>
            <ActionLink href={ROUTES.distributions} variant="secondary">
              Back to distributions
            </ActionLink>
            {phase.markerCleared && <Button onClick={startAnother}>Create another round</Button>}
          </div>
        </section>
      );
    }
  }

  return (
    <section className="max-w-2xl space-y-4" aria-label="Protected distribution creation">
      <PageHeader
        title="Create distribution round"
        description="This round will initially contain no households."
      />
      {content}
    </section>
  );
}
