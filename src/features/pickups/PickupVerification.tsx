"use client";

import { useEffect, useRef, useState } from "react";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { distributionReadAdapter } from "../distributions/distribution-read";
import { refreshDistributionReads } from "../distributions/distribution-invalidation";
import { useDistributionRead } from "../distributions/use-distribution-reads";
import { PickupCamera } from "./PickupCamera";
import { pickupErrors, requestPickup, type PickupMode } from "./pickup-api";
import { decodeQrImage } from "./pickup-image";

type RoundOption = { id: string; name: string };
type Attempt = { round: RoundOption; token: string };
type Flow =
  | { step: "ready" | "camera" }
  | { step: "busy"; mode: PickupMode }
  | { step: "eligible"; attempt: Attempt; familyName: string; area: string }
  | { step: "unresolved"; attempt: Attempt; pending?: boolean; message?: string }
  | { step: "recorded" | "stored" | "duplicate"; round: RoundOption; time: string }
  | { step: "error"; message: string };

async function loadActiveRounds(signal: AbortSignal) {
  const first = await distributionReadAdapter.list({ status: "active", page: 1 }, signal);
  const rows = [...first.rows];
  for (let page = 2; page <= first.pageCount; page++) {
    signal.throwIfAborted();
    const next = await distributionReadAdapter.list({ status: "active", page }, signal);
    if (next.page !== page) break;
    rows.push(...next.rows);
  }
  const data = [
    ...new Map(
      rows.filter((round) => round.status === "active").map(({ id, name }) => [id, { id, name }]),
    ).values(),
  ];
  return { status: data.length ? ("success" as const) : ("empty" as const), data };
}

export function PickupVerification({
  userId,
  initialRoundId,
}: {
  userId: string;
  initialRoundId?: string;
}) {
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
      <PageHeader
        title="QR verification"
        description="Select an active round, scan the household card and review the assignment before confirming pickup."
      />
      {sessionUser === undefined ? (
        <p role="status">Checking your session…</p>
      ) : sessionUser === userId ? (
        <PickupFlow key={initialRoundId} userId={userId} initialRoundId={initialRoundId} />
      ) : (
        <Alert tone="danger" title="Staff session unavailable">
          Sign in again to verify pickups.
        </Alert>
      )}
    </>
  );
}

function PickupFlow({ userId, initialRoundId }: { userId: string; initialRoundId?: string }) {
  const rounds = useDistributionRead(distributionReadAdapter, loadActiveRounds);
  const options = rounds.status === "success" || rounds.status === "empty" ? rounds.data : [];
  const [choice, setChoice] = useState(initialRoundId ?? "");
  const [flow, setFlow] = useState<Flow>({ step: "ready" });
  const [waiting, setWaiting] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState<string>();
  const actionLock = useRef(false);
  const cooldown = useRef(0);
  const eligibleHeading = useRef<HTMLHeadingElement>(null);
  const selected =
    options.find(({ id }) => id === choice) ?? (options.length === 1 ? options[0] : undefined);
  const locked = flow.step === "busy" || flow.step === "unresolved";

  useEffect(() => {
    if (flow.step === "eligible") eligibleHeading.current?.focus();
  }, [flow.step]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (Date.now() >= cooldown.current) setWaiting(false);
    }, 250);
    return () => clearInterval(timer);
  }, [waiting]);

  async function run(mode: PickupMode, attempt: Attempt, afterPending = false) {
    if (actionLock.current || Date.now() < cooldown.current) return;
    actionLock.current = true;
    setFlow({ step: "busy", mode });
    const outcome = await requestPickup(userId, mode, attempt.round.id, attempt.token);
    actionLock.current = false;

    if (outcome.kind === "eligible") {
      setFlow({ step: "eligible", attempt, familyName: outcome.familyName, area: outcome.area });
      return;
    }
    if (outcome.kind === "recorded" || outcome.kind === "stored") {
      setFlow({ step: outcome.kind, round: attempt.round, time: outcome.pickedUpAt });
      refreshDistributionReads();
      return;
    }
    if (outcome.kind === "rejected" && outcome.code === "ALREADY_COLLECTED" && outcome.pickedUpAt) {
      setFlow({ step: "duplicate", round: attempt.round, time: outcome.pickedUpAt });
      refreshDistributionReads();
      return;
    }
    const message = outcome.kind === "rejected" ? pickupErrors[outcome.code][1] : undefined;
    if (outcome.kind === "rejected" && outcome.retryAfter !== undefined) {
      cooldown.current = Date.now() + outcome.retryAfter * 1000;
      setWaiting(outcome.retryAfter > 0);
    }
    if (
      outcome.kind === "rejected" &&
      ["NOT_FOUND", "ROUND_INACTIVE", "STATUS_UNAVAILABLE"].includes(outcome.code)
    ) {
      rounds.refresh();
    }
    if (mode === "status" || afterPending || (mode === "confirm" && outcome.kind === "unknown")) {
      setFlow({ step: "unresolved", attempt, pending: outcome.kind === "pending", message });
      return;
    }
    setFlow({
      step: "error",
      message: message ?? "Could not check eligibility. Scan again when connected.",
    });
  }

  async function uploadImage(file: File, round: RoundOption) {
    setImageBusy(true);
    setImageError(undefined);
    try {
      const token = await decodeQrImage(file);
      await run("check", { round, token });
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "Could not read the QR image.");
    } finally {
      setImageBusy(false);
    }
  }

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <label htmlFor="pickup-round" className="mb-2 block font-semibold">
          Active distribution round
        </label>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <select
            id="pickup-round"
            className="min-h-11 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-3"
            disabled={locked || !options.length}
            value={selected?.id ?? ""}
            onChange={(event) => {
              setChoice(event.target.value);
              setFlow({ step: "ready" });
            }}
          >
            <option value="">Select an active round</option>
            {options.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            disabled={locked || rounds.status === "loading"}
            onClick={() => {
              setFlow({ step: "ready" });
              rounds.refresh();
            }}
          >
            Refresh rounds
          </Button>
        </div>
        {rounds.status === "loading" && (
          <p className="mt-3" role="status">
            Loading active rounds…
          </p>
        )}
        {rounds.status === "empty" && (
          <p className="mt-3" role="status">
            No active distribution rounds.
          </p>
        )}
        {rounds.status === "error" && (
          <p className="mt-3" role="alert">
            Could not load active rounds. Refresh to try again.
          </p>
        )}
        {flow.step === "camera" && selected && (
          <PickupCamera
            key={selected.id}
            onScan={(token) => void run("check", { round: selected, token })}
            onClose={() => setFlow({ step: "ready" })}
          />
        )}
        {(flow.step === "ready" ||
          flow.step === "error" ||
          (flow.step === "eligible" && flow.attempt.round.id !== selected?.id)) && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              disabled={!selected || waiting || imageBusy}
              onClick={() => setFlow({ step: "camera" })}
            >
              Start scanner
            </Button>
            <label className="inline-flex min-h-11 cursor-pointer items-center underline">
              Upload QR image
              <input
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={!selected || waiting || imageBusy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file && selected) void uploadImage(file, selected);
                }}
              />
            </label>
          </div>
        )}
        {imageBusy && <p role="status">Reading QR image...</p>}
        {imageError && <p role="alert">{imageError}</p>}
      </Card>
      {flow.step === "busy" && (
        <p role="status">
          {flow.mode === "confirm"
            ? "Confirming pickup…"
            : flow.mode === "status"
              ? "Checking pickup status…"
              : "Checking eligibility…"}
        </p>
      )}
      {flow.step === "error" && (
        <Alert tone="danger" title="Pickup check unavailable">
          {flow.message}
        </Alert>
      )}
      {flow.step === "eligible" && flow.attempt.round.id === selected?.id && (
        <Card>
          <h2 ref={eligibleHeading} tabIndex={-1} className="text-xl font-semibold">
            Review eligible assignment
          </h2>
          <p className="mt-2">{flow.attempt.round.name}</p>
          <dl className="mt-3 grid gap-2">
            <div>
              <dt className="font-semibold">Household</dt>
              <dd>{flow.familyName}</dd>
            </div>
            <div>
              <dt className="font-semibold">Area</dt>
              <dd>{flow.area}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={waiting} onClick={() => void run("confirm", flow.attempt)}>
              Confirm pickup
            </Button>
            <Button
              variant="secondary"
              disabled={waiting}
              onClick={() => setFlow({ step: "camera" })}
            >
              Scan again
            </Button>
          </div>
        </Card>
      )}
      {flow.step === "unresolved" && (
        <Card>
          <Alert tone="warning" title="Pickup outcome unknown">
            {flow.attempt.round.name}. Check the stored pickup status before another handover.
          </Alert>
          {flow.message && (
            <p className="mt-3" role="alert">
              {flow.message}
            </p>
          )}
          {flow.pending && (
            <p className="mt-3" role="status">
              No pickup is visible yet. An earlier confirmation can still arrive. Start another
              check only once you have established that it is safe to retry.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={waiting} onClick={() => void run("status", flow.attempt)}>
              Check pickup status
            </Button>
            {flow.pending && (
              <Button
                variant="secondary"
                disabled={waiting || selected?.id !== flow.attempt.round.id}
                onClick={() => void run("check", flow.attempt, true)}
              >
                Start a fresh eligibility check
              </Button>
            )}
          </div>
        </Card>
      )}
      {(flow.step === "recorded" || flow.step === "stored" || flow.step === "duplicate") && (
        <Card>
          <Alert
            tone={flow.step === "duplicate" ? "warning" : "success"}
            title={
              flow.step === "recorded"
                ? "Pickup recorded"
                : flow.step === "stored"
                  ? "Pickup already recorded"
                  : "Aid already collected for this round"
            }
          >
            {flow.round.name} ·{" "}
            <time dateTime={flow.time}>{new Date(flow.time).toLocaleString()}</time>
          </Alert>
          <Button className="mt-4" onClick={() => setFlow({ step: "ready" })}>
            Scan next household
          </Button>
        </Card>
      )}
    </div>
  );
}
