"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ActionLink } from "../../../components/ui/ActionLink";
import { Button } from "../../../components/ui/Button";
import { ROUTES } from "../../../config/routes";
import { useDistributionSession } from "../distribution-session";

/** Scope the demonstration label, feedback and route focus to this feature. */
export function DistributionFrame({
  children,
  back = true,
  feedback = true,
}: {
  children: ReactNode;
  back?: boolean;
  feedback?: boolean;
}) {
  const { state, dispatch, live } = useDistributionSession();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const root = useRef<HTMLElement>(null);
  // Activity runs cleanup when hiding a route. Clear only feedback, never round data.
  useEffect(() => {
    if (feedback) return () => dispatch({ type: "dismiss" });
  }, [dispatch, feedback]);
  useEffect(() => {
    const heading = root.current?.querySelector("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [pathname, search]);
  return (
    <section ref={root} aria-label="Distribution management" className="min-w-0">
      <div className="mb-4 flex items-center justify-between gap-3">
        {back ? (
          <ActionLink href={ROUTES.distributions} variant="ghost" size="sm">
            Back to distributions
          </ActionLink>
        ) : (
          <span />
        )}
        {!live && <span className="text-xs text-ink-subtle">Demo workspace</span>}
      </div>
      {feedback && state.notice && (
        <div className="mb-4 flex items-center justify-between gap-3 border-l-2 border-success-strong bg-success-soft px-4 py-2 text-sm text-success-strong">
          <p role="status" className="min-w-0 flex-1 break-words">
            {state.notice}
          </p>
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0"
            aria-label="Dismiss notification"
            onClick={() => dispatch({ type: "dismiss" })}
          >
            Dismiss
          </Button>
        </div>
      )}
      {children}
    </section>
  );
}
