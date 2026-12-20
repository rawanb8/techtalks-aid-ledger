"use client";

import { useRef, useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { transitionRound } from "../activate-round";
import { refreshDistributionReads } from "../distribution-invalidation";

type Target = "active" | "cancelled" | "completed";
const copy = {
  active: {
    action: "Activate round",
    confirm: "Confirm activation",
    busy: "Activating...",
    outcome: "Activation outcome unknown.",
    failure: "The round could not be activated.",
    review: "Activate this round to allow eligible assigned households to collect?",
  },
  cancelled: {
    action: "Cancel round",
    confirm: "Confirm cancellation",
    busy: "Cancelling...",
    outcome: "Cancellation outcome unknown.",
    failure: "The round could not be cancelled.",
    review:
      "Cancel this planned round? It will become read-only. Assignment and pickup history will be preserved.",
  },
  completed: {
    action: "Complete round",
    confirm: "Confirm completion",
    busy: "Completing...",
    outcome: "Completion outcome unknown.",
    failure: "The round could not be completed.",
    review:
      "Complete this active round? Further pickups will be blocked and the round will become read-only. Assignment and pickup history will be preserved.",
  },
};

export function RoundActivation({ roundId }: { roundId: string }) {
  return <RoundTransitions roundId={roundId} targets={["active"]} />;
}

/** Rendered only inside the coordinator-protected distribution detail route. */
export function RoundTransitions({
  roundId,
  targets,
}: {
  roundId: string;
  targets: readonly Target[];
}) {
  const [target, setTarget] = useState<Target>(targets[0]);
  const text = copy[target];
  const [state, setState] = useState<"idle" | "review" | "busy" | "rejected" | "unknown">("idle");
  const locked = useRef(false);

  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    setState("busy");
    const result = await transitionRound(roundId, target);
    if (result === "confirmed") {
      refreshDistributionReads();
      return;
    }
    setState(result);
    locked.current = false;
  }

  if (state === "unknown" || state === "rejected") {
    return (
      <div className="space-y-3">
        <Alert tone="warning">
          {state === "unknown" ? text.outcome : text.failure} Reload the stored round status before
          trying again.
        </Alert>
        <Button variant="secondary" onClick={refreshDistributionReads}>
          Reload round status
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {state === "review" && <p>{text.review}</p>}
      <div className="flex flex-wrap gap-3">
        {state === "idle" ? (
          targets.map((next) => (
            <Button
              key={next}
              variant="secondary"
              onClick={() => {
                setTarget(next);
                setState("review");
              }}
            >
              {copy[next].action}
            </Button>
          ))
        ) : (
          <>
            <Button disabled={state === "busy"} onClick={() => void confirm()}>
              {state === "busy" ? text.busy : text.confirm}
            </Button>
            <Button
              variant="secondary"
              disabled={state === "busy"}
              onClick={() => setState("idle")}
            >
              Keep round unchanged
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
