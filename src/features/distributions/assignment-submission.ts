"use client";

import { useRef, useState } from "react";

export type AssignmentOutcome =
  | {
      status: "confirmed";
      acceptedIds: readonly string[];
      rejectedIds: readonly string[];
      canRetryRejected: boolean;
    }
  | { status: "failed"; canRetry: boolean }
  | { status: "uncertain" };

export type SubmitAssignments = (ids: readonly string[]) => Promise<AssignmentOutcome>;

export type AssignmentFeedback =
  | { status: "idle" | "submitting" | "uncertain" }
  | { status: "failed"; canRetry: boolean }
  | { status: "result"; accepted: number; rejected: number; canRetry: boolean };

/** Consumes outcomes from the protected write owner. Mount per round and session. */
export function useAssignmentSubmission(
  submitAssignments: SubmitAssignments | undefined,
  onAccepted: (ids: ReadonlySet<string>) => void,
) {
  const lock = useRef<"idle" | "in-flight" | "uncertain">("idle");
  const [feedback, setFeedback] = useState<AssignmentFeedback>({ status: "idle" });
  const [confirmedIds, setConfirmedIds] = useState<ReadonlySet<string>>(new Set());

  function markUncertain() {
    lock.current = "uncertain";
    setFeedback({ status: "uncertain" });
  }

  async function submit(ids: readonly string[]) {
    if (!submitAssignments || lock.current !== "idle" || ids.length === 0) return;
    lock.current = "in-flight";
    setFeedback({ status: "submitting" });
    try {
      const outcome = await submitAssignments(ids);
      if (outcome.status === "uncertain") {
        markUncertain();
        return;
      }
      if (outcome.status === "failed") {
        setFeedback(outcome);
        return;
      }
      const reported = new Set([...outcome.acceptedIds, ...outcome.rejectedIds]);
      if (
        reported.size !== ids.length ||
        reported.size !== outcome.acceptedIds.length + outcome.rejectedIds.length ||
        ids.some((id) => !reported.has(id))
      ) {
        markUncertain();
        return;
      }
      const accepted = new Set(outcome.acceptedIds);
      setConfirmedIds((previous) => new Set([...previous, ...accepted]));
      onAccepted(accepted);
      setFeedback({
        status: "result",
        accepted: accepted.size,
        rejected: outcome.rejectedIds.length,
        canRetry: outcome.canRetryRejected,
      });
    } catch {
      markUncertain();
    } finally {
      if (lock.current === "in-flight") lock.current = "idle";
    }
  }

  function editSelection() {
    if (lock.current === "idle") setFeedback({ status: "idle" });
  }

  return { confirmedIds, feedback, submit, editSelection };
}
