"use client";
import { ActionLink } from "../../../components/ui/ActionLink";
import { Button } from "../../../components/ui/Button";
import { ROUTES } from "../../../config/routes";
import { useDistributionSession } from "../distribution-session";
import { AuthoritativeDistributionList } from "./AuthoritativeDistributionList";
import { CreationNotice } from "./CreationNotice";

/** Compose existing read UI without changing its team-owned query contract. */
export function DistributionHome() {
  const { state, dispatch, creation } = useDistributionSession();
  const hasDraft = Boolean(
    state.draft.fields.name ||
    state.draft.fields.distribution_date ||
    state.draft.selectedIds.length,
  );
  return (
    <>
      <CreationNotice />
      {hasDraft && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
          <span>Draft in progress</span>
          <ActionLink href={ROUTES.newDistribution} variant="secondary" size="sm">
            Continue draft
          </ActionLink>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (["ready", "error", "loading"].includes(creation.snapshot().status))
                dispatch({ type: "discard" });
            }}
          >
            Discard draft
          </Button>
        </div>
      )}
      <AuthoritativeDistributionList
        actions={<ActionLink href={ROUTES.newDistribution}>Create distribution round</ActionLink>}
      />
    </>
  );
}
