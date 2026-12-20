"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ActionLink } from "../../components/ui/ActionLink";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/form/Input";
import { LoadingState } from "../../components/ui/LoadingState";
import { PageHeader } from "../../components/ui/PageHeader";
import { distributionHref } from "../../config/routes";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useDistributionDetails } from "../distributions/use-distribution-reads";
import { PickupCamera } from "./PickupCamera";
import { parsePickupCode, pickupErrors, requestPickup, type PickupOutcome } from "./pickup-api";

export function HistoricalPickupStatus({ userId, roundId }: { userId: string; roundId: string }) {
  const [sessionUser, setSessionUser] = useState<string | null>();
  useEffect(() => {
    try {
      const { data } = getSupabaseBrowserClient().auth.onAuthStateChange((_event, session) => {
        setSessionUser(session?.user.id ?? null);
      });
      return () => data.subscription.unsubscribe();
    } catch {
      queueMicrotask(() => setSessionUser(null));
    }
  }, []);

  return (
    <>
      <ActionLink href={distributionHref(roundId)} variant="ghost" className="mb-4">
        Back to round details
      </ActionLink>
      {sessionUser === undefined ? (
        <LoadingState />
      ) : sessionUser === userId ? (
        <ClosedRoundLookup userId={userId} roundId={roundId} />
      ) : (
        <Alert tone="warning" title="Coordinator session unavailable">
          Sign in again to check historical pickup status.
        </Alert>
      )}
    </>
  );
}

function ClosedRoundLookup({ userId, roundId }: { userId: string; roundId: string }) {
  const round = useDistributionDetails(roundId);
  if (round.status === "loading") return <LoadingState />;
  if (round.status === "error")
    return (
      <Alert tone="danger" title="Round unavailable">
        {round.error.message}
        <Button variant="secondary" className="mt-3" onClick={round.retry}>
          Try again
        </Button>
      </Alert>
    );
  if (round.status !== "success")
    return (
      <Alert tone="warning" title="Round unavailable">
        Return to distributions and choose an existing closed round.
      </Alert>
    );
  if (round.data.status !== "completed" && round.data.status !== "cancelled")
    return (
      <Alert tone="info" title="Round is still open">
        Historical reconciliation is available after a round is completed or cancelled. Return to
        round details to view its current actions.
      </Alert>
    );
  return (
    <>
      <PageHeader
        title="Check pickup status"
        description={`${round.data.name} · ${round.data.status}`}
      />
      <StatusLookup key={roundId} userId={userId} roundId={roundId} />
    </>
  );
}

/** This workflow invokes only the protected read-only status operation. */
function StatusLookup({ userId, roundId }: { userId: string; roundId: string }) {
  const [code, setCode] = useState("");
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [outcome, setOutcome] = useState<PickupOutcome>();
  const [waiting, setWaiting] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const token = useRef<string | null>(null);
  const locked = useRef(false);
  const active = useRef(false);
  const cooldown = useRef(0);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      token.current = null;
    };
  }, []);
  useEffect(() => {
    if (outcome || message) resultHeading.current?.focus();
  }, [outcome, message]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (Date.now() >= cooldown.current) setWaiting(false);
    }, 250);
    return () => clearInterval(timer);
  }, [waiting]);

  async function check(value: string) {
    if (locked.current || Date.now() < cooldown.current) return;
    locked.current = true;
    token.current = value;
    setCanRetry(true);
    setCode("");
    setCamera(false);
    setMessage(undefined);
    setOutcome(undefined);
    setBusy(true);
    try {
      const result = await requestPickup(userId, "status", roundId, value);
      if (!active.current) return;
      setOutcome(result);
      if (result.kind === "rejected" && result.retryAfter !== undefined) {
        cooldown.current = Date.now() + result.retryAfter * 1000;
        setWaiting(result.retryAfter > 0);
      }
    } finally {
      locked.current = false;
      if (active.current) setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parsePickupCode(code.trim());
    if (!parsed) {
      token.current = null;
      setCanRetry(false);
      setOutcome(undefined);
      setMessage(
        "Enter the complete AidLedger QR code with its aidledger:v1: prefix and valid UUID.",
      );
      return;
    }
    void check(parsed);
  }

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <p className="mb-4 text-sm text-ink-muted">
          Scan or enter the household card to read the stored status for this closed round. This
          lookup preserves pickup and assignment history.
        </p>
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="historical-pickup-code" className="block font-semibold">
            AidLedger QR code
          </label>
          <Input
            id="historical-pickup-code"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              setOutcome(undefined);
              setMessage(undefined);
              token.current = null;
              setCanRetry(false);
            }}
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={busy || waiting || camera}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || waiting || camera || !code.trim()}>
              Check pickup status
            </Button>
            <Button
              variant="secondary"
              disabled={busy || waiting || camera}
              onClick={() => {
                setCode("");
                token.current = null;
                setCanRetry(false);
                setCamera(true);
                setOutcome(undefined);
                setMessage(undefined);
              }}
            >
              Scan household QR
            </Button>
          </div>
        </form>
        {camera && (
          <PickupCamera onScan={(value) => void check(value)} onClose={() => setCamera(false)} />
        )}
        {busy && (
          <p role="status" className="mt-3">
            Checking stored pickup status…
          </p>
        )}
        {waiting && (
          <p role="status" className="mt-3">
            Too many requests. Wait before checking again.
          </p>
        )}
      </Card>
      {(outcome || message) && (
        <Card>
          <h2 ref={resultHeading} tabIndex={-1} className="mb-2 text-lg font-semibold">
            Stored pickup status
          </h2>
          {message ? (
            <Alert tone="warning">{message}</Alert>
          ) : outcome?.kind === "stored" ? (
            <Alert tone="success" title="Pickup already recorded">
              <time dateTime={outcome.pickedUpAt}>
                {new Date(outcome.pickedUpAt).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })}{" "}
                (Beirut)
              </time>
            </Alert>
          ) : outcome?.kind === "pending" ? (
            <Alert tone="info" title="No pickup visible at lookup time">
              The stored status is pending. A delayed confirmation may still arrive. Reconcile with
              the coordinator before any further aid handover.
            </Alert>
          ) : (
            <Alert tone="warning" title="Pickup status unresolved">
              {outcome?.kind === "rejected" && outcome.code === "NOT_FOUND"
                ? "No authorized pickup status is available for this code and round. Check the household card and round."
                : outcome?.kind === "rejected"
                  ? pickupErrors[outcome.code][1]
                  : "Could not verify the stored result. Check again when connected and escalate if it remains unavailable."}
            </Alert>
          )}
          {canRetry && (
            <Button
              variant="secondary"
              className="mt-3"
              disabled={busy || waiting || camera}
              onClick={() => {
                if (token.current) void check(token.current);
              }}
            >
              Check status again
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}
