"use client";

import { useRef, useState } from "react";

export type AssignmentErrorCode =
  | "INVALID_INPUT"
  | "SIGN_IN_REQUIRED"
  | "FORBIDDEN"
  | "ROUND_NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "ROUND_NOT_ASSIGNABLE"
  | "HOUSEHOLDS_NOT_ELIGIBLE"
  | "PICKUP_HISTORY_PROTECTED"
  | "IDEMPOTENCY_KEY_REUSED"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "INTERNAL"
  | "SERVICE_UNAVAILABLE";

export type RejectedHousehold = {
  beneficiaryId: string;
  reason: "not_found" | "household_inactive" | "household_duplicate" | "pickup_exists";
};

export type AssignmentOutcome =
  | {
      status: "confirmed";
      acceptedIds: readonly string[];
      addedCount?: number;
      alreadyAssignedCount?: number;
    }
  | {
      status: "rejected";
      code: AssignmentErrorCode;
      rejectedHouseholds?: readonly RejectedHousehold[];
    }
  | {
      status: "unknown";
    };

export type SubmitAssignments = (ids: readonly string[]) => Promise<AssignmentOutcome>;

export type AssignmentFeedback =
  | { status: "idle" | "submitting" | "uncertain" }
  | {
      status: "failed";
      code: AssignmentErrorCode;
      rejectedHouseholds: readonly RejectedHousehold[];
      canRetry: boolean;
    }
  | {
      status: "result";
      accepted: number;
      addedCount?: number;
      alreadyAssignedCount?: number;
    };

export function useAssignmentSubmission(
  submitAssignments: SubmitAssignments | undefined,
  onAccepted: (ids: ReadonlySet<string>) => void,
) {
  const lock = useRef<"idle" | "in-flight" | "uncertain">("idle");

  const [feedback, setFeedback] = useState<AssignmentFeedback>({
    status: "idle",
  });

  const [confirmedIds, setConfirmedIds] = useState<ReadonlySet<string>>(new Set());

  function markUncertain() {
    lock.current = "uncertain";
    setFeedback({ status: "uncertain" });
  }

  async function submit(ids: readonly string[]) {
    if (!submitAssignments || lock.current !== "idle" || ids.length === 0) {
      return;
    }

    const requestedIds = [...new Set(ids)];

    lock.current = "in-flight";
    setFeedback({ status: "submitting" });

    try {
      const outcome = await submitAssignments(requestedIds);

      if (outcome.status === "unknown") {
        markUncertain();
        return;
      }

      if (outcome.status === "rejected") {
        if (outcome.code === "INTERNAL" || outcome.code === "SERVICE_UNAVAILABLE") {
          markUncertain();
          return;
        }

        setFeedback({
          status: "failed",
          code: outcome.code,
          rejectedHouseholds: (outcome.rejectedHouseholds ?? []).filter((household) =>
            requestedIds.includes(household.beneficiaryId),
          ),
          canRetry: outcome.code === "RATE_LIMITED",
        });

        return;
      }

      if (outcome.status !== "confirmed") {
        markUncertain();
        return;
      }

      const accepted = new Set(outcome.acceptedIds);

      if (
        accepted.size !== requestedIds.length ||
        accepted.size !== outcome.acceptedIds.length ||
        requestedIds.some((id) => !accepted.has(id))
      ) {
        markUncertain();
        return;
      }

      setConfirmedIds((previous) => new Set([...previous, ...accepted]));

      onAccepted(accepted);

      setFeedback({
        status: "result",
        accepted: accepted.size,
        addedCount: outcome.addedCount,
        alreadyAssignedCount: outcome.alreadyAssignedCount,
      });
    } catch {
      markUncertain();
    } finally {
      if (lock.current === "in-flight") {
        lock.current = "idle";
      }
    }
  }

  function editSelection() {
    if (lock.current === "idle") {
      setFeedback({ status: "idle" });
    }
  }

  // Called only after a successful authoritative membership read. Never sends a write.
  function reconciled(assignedIds: readonly string[]) {
    if (lock.current === "in-flight") return;
    lock.current = "idle";
    onAccepted(new Set(assignedIds));
    setFeedback({ status: "idle" });
  }

  return {
    confirmedIds,
    feedback,
    submit,
    editSelection,
    reconciled,
  };
}
