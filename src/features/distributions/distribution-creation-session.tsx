"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { createDistribution } from "./distribution-write-api";
import { refreshDistributionReads } from "./distribution-invalidation";
import { validateProtectedDistribution, type DistributionFields } from "./distribution-validation";

type Result = Awaited<ReturnType<typeof createDistribution>>;
type Rejection = Extract<Result, { outcome: "rejected" }>;
type Attempt = {
  key: string;
  payload: DistributionFields & { beneficiary_ids: [] };
};
type RecoveryIssue =
  | { reason: "storage" | "session" | "reconcile" }
  | { reason: "rejected"; error: Rejection["error"] };
type Phase =
  | { status: "checking" | "details" | "submitting" }
  | { status: "review"; payload: Attempt["payload"] }
  | { status: "unknown"; attempt: Attempt; issue?: RecoveryIssue }
  | { status: "blocked"; reason: "reconcile" | "storage" | "session" }
  | { status: "blocked"; reason: "key-conflict"; attempt: Attempt }
  | {
      status: "confirmed";
      result: Extract<Result, { outcome: "confirmed" }>;
      markerCleared: boolean;
    }
  | {
      status: "rejected";
      result: Rejection;
      markerCleared: boolean;
    };

const emptyFields = { name: "", distribution_date: "" };
const CreationContext = createContext<ReturnType<typeof useCreationState> | null>(null);

function useCreationState(coordinatorId: string) {
  // The tab stores only the attempt key, under the verified coordinator's UUID.
  const marker = `aidledger:distribution-create:pending:${coordinatorId}`;
  const [fields, setFields] = useState<DistributionFields>(emptyFields);
  const current = useRef<Phase>({ status: "checking" });
  const [phase, setPhase] = useState<Phase>({ status: "checking" });

  const transition = useCallback((next: Phase) => {
    // Claim the transition synchronously, before any auth or network wait.
    current.current = next;
    setPhase(next);
  }, []);

  useEffect(() => {
    let active = true;
    // Read after hydration. A blocked or unreadable marker must never enable Create.
    queueMicrotask(() => {
      if (!active || current.current.status !== "checking") return;
      try {
        transition(
          sessionStorage.getItem(marker) === null
            ? { status: "details" }
            : { status: "blocked", reason: "reconcile" },
        );
      } catch {
        transition({ status: "blocked", reason: "storage" });
      }
    });
    return () => {
      active = false;
    };
  }, [marker, transition]);

  function updateFields(next: DistributionFields) {
    if (current.current.status === "details") setFields(next);
  }

  function review() {
    if (current.current.status !== "details") return;
    const validated = validateProtectedDistribution(fields);
    if (validated.valid) {
      transition({ status: "review", payload: { ...validated.payload, beneficiary_ids: [] } });
    }
  }

  function edit() {
    const state = current.current;
    if (state.status === "review" || (state.status === "rejected" && state.markerCleared)) {
      transition({ status: "details" });
    }
  }

  function startAnother() {
    const state = current.current;
    if (state.status === "confirmed" && state.markerCleared) transition({ status: "details" });
  }

  async function submit() {
    const state = current.current;
    if (state.status !== "review" && state.status !== "unknown") return;
    transition({ status: "submitting" });

    function failCheck(reason: "storage" | "session" | "reconcile") {
      transition(
        state.status === "unknown"
          ? { status: "unknown", attempt: state.attempt, issue: { reason } }
          : { status: "blocked", reason },
      );
    }

    let accessToken: string;
    try {
      const { data, error } = await getSupabaseBrowserClient().auth.getSession();
      const session = data.session;
      if (error || session?.user.id !== coordinatorId || !session.access_token) {
        failCheck("session");
        return;
      }
      accessToken = session.access_token;
    } catch {
      failCheck("session");
      return;
    }

    let attempt: Attempt;
    try {
      const stored = sessionStorage.getItem(marker);
      if (state.status === "unknown") {
        if (stored !== state.attempt.key) {
          failCheck("reconcile");
          return;
        }
        attempt = state.attempt;
      } else {
        if (stored !== null) {
          failCheck("reconcile");
          return;
        }
        attempt = { key: crypto.randomUUID(), payload: state.payload };
        sessionStorage.setItem(marker, attempt.key);
        if (sessionStorage.getItem(marker) !== attempt.key) {
          failCheck("storage");
          return;
        }
      }
    } catch {
      failCheck("storage");
      return;
    }

    let result: Result;
    try {
      result = await createDistribution(attempt.payload, {
        idempotencyKey: attempt.key,
        accessToken,
      });
    } catch {
      result = { outcome: "unknown" };
    }
    if (result.outcome === "unknown") {
      transition({ status: "unknown", attempt });
      return;
    }
    if (result.outcome === "rejected") {
      if (result.error.code === "IDEMPOTENCY_KEY_REUSED") {
        transition({ status: "blocked", reason: "key-conflict", attempt });
        return;
      }
      // A rejection of this retry says nothing about the first request's commit.
      if (state.status === "unknown") {
        transition({
          status: "unknown",
          attempt,
          issue: { reason: "rejected", error: result.error },
        });
        return;
      }
    }

    let markerCleared = false;
    try {
      if (sessionStorage.getItem(marker) === attempt.key) {
        sessionStorage.removeItem(marker);
        markerCleared = sessionStorage.getItem(marker) === null;
      }
    } catch {
      // The response is definitive, but a new creation must wait for reconciliation.
    }
    if (result.outcome === "confirmed") {
      refreshDistributionReads();
      setFields(emptyFields);
      transition({ status: "confirmed", result, markerCleared });
    } else {
      transition({ status: "rejected", result, markerCleared });
    }
  }

  return { coordinatorId, fields, phase, updateFields, review, edit, startAnother, submit };
}

export function DistributionCreationProvider({
  coordinatorId,
  children,
}: {
  coordinatorId: string;
  children: ReactNode;
}) {
  return (
    <CoordinatorCreationProvider key={coordinatorId} coordinatorId={coordinatorId}>
      {children}
    </CoordinatorCreationProvider>
  );
}

function CoordinatorCreationProvider({
  coordinatorId,
  children,
}: {
  coordinatorId: string;
  children: ReactNode;
}) {
  const state = useCreationState(coordinatorId);
  return <CreationContext.Provider value={state}>{children}</CreationContext.Provider>;
}

export function useProtectedDistributionCreation() {
  const state = useContext(CreationContext);
  if (!state) throw new Error("Protected creation requires DistributionCreationProvider.");
  return state;
}
