"use client";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { useDistributionSession } from "../distribution-session";

export function CreationNotice() {
  const { state, dispatch } = useDistributionSession();
  if (!state.notice) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <Alert tone="success" className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        {state.notice}
      </Alert>
      <Button variant="ghost" size="sm" onClick={() => dispatch({ type: "dismiss" })}>
        Dismiss notification
      </Button>
    </div>
  );
}
