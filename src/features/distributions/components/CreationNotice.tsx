"use client";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { useDistributionSession } from "../distribution-session";

export function CreationNotice() {
  const { state, dispatch } = useDistributionSession();
  if (!state.notice) return null;
  return (
    <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
      <Alert tone="success" className="w-full min-w-0 flex-1 [overflow-wrap:anywhere]">
        {state.notice}
      </Alert>
      <Button
        variant="ghost"
        size="sm"
        className="self-end sm:self-auto"
        onClick={() => dispatch({ type: "dismiss" })}
      >
        Dismiss notification
      </Button>
    </div>
  );
}
