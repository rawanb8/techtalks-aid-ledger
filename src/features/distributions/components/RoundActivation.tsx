"use client";

import { useRef, useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { activateRound } from "../activate-round";
import { refreshDistributionReads } from "../distribution-invalidation";

export function RoundActivation({ roundId }: { roundId: string }) {
  const [state, setState] = useState<"idle" | "review" | "busy" | "rejected" | "unknown">("idle");
  const locked = useRef(false);

  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    setState("busy");
    const result = await activateRound(roundId);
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
          {state === "unknown"
            ? "Activation outcome unknown."
            : "The round could not be activated."}{" "}
          Reload the stored round status before trying again.
        </Alert>
        <Button variant="secondary" onClick={refreshDistributionReads}>
          Reload round status
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {state === "review" && (
        <p>Activate this round to allow eligible assigned households to collect?</p>
      )}
      <div className="flex flex-wrap gap-3">
        {state === "idle" ? (
          <Button variant="secondary" onClick={() => setState("review")}>
            Activate round
          </Button>
        ) : (
          <>
            <Button disabled={state === "busy"} onClick={() => void confirm()}>
              {state === "busy" ? "Activating…" : "Confirm activation"}
            </Button>
            <Button
              variant="secondary"
              disabled={state === "busy"}
              onClick={() => setState("idle")}
            >
              Cancel
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
