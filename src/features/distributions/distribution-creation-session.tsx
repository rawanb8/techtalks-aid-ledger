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
import {
  isRecord,
  isUuid,
  parseCreationInput,
} from "../../../supabase/functions/_shared/distribution-creation";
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
      attempt: Attempt;
      markerCleared: boolean;
      recovered: boolean;
    }
  | {
      status: "rejected";
      result: Rejection;
      attempt: Attempt;
      markerCleared: boolean;
    };

const emptyFields = { name: "", distribution_date: "" };
const CreationContext = createContext<ReturnType<typeof useCreationState> | null>(null);

function useCreationState(coordinatorId: string) {
  // Store only the normalized empty-round request and key for this coordinator.
  const marker = `aidledger:distribution-create:pending:${coordinatorId}`;
  function serialize(attempt: Attempt) {
    return JSON.stringify({ version: 1, actor: coordinatorId, ...attempt });
  }

  const [fields, setFields] = useState<DistributionFields>(emptyFields);
  const sessionEnded = useRef(false);
  const current = useRef<Phase>({ status: "checking" });
  const [phase, setPhase] = useState<Phase>({ status: "checking" });

  const transition = useCallback((next: Phase) => {
    // Claim the transition synchronously, before any auth or network wait.
    current.current = next;
    setPhase(next);
  }, []);

  const restore = useCallback(() => {
    try {
      const stored = sessionStorage.getItem(marker);
      if (stored === null) {
        transition({ status: "details" });
        return;
      }
      let context: unknown;
      try {
        context = JSON.parse(stored);
      } catch {
        transition({ status: "blocked", reason: "reconcile" });
        return;
      }
      if (
        !isRecord(context) ||
        context.version !== 1 ||
        context.actor !== coordinatorId ||
        !isUuid(context.key) ||
        !isRecord(context.payload)
      ) {
        transition({ status: "blocked", reason: "reconcile" });
        return;
      }
      const payload = parseCreationInput(context.payload);
      if (
        !payload ||
        payload.beneficiary_ids.length !== 0 ||
        payload.name !== context.payload.name ||
        !Array.isArray(context.payload.beneficiary_ids)
      ) {
        transition({ status: "blocked", reason: "reconcile" });
        return;
      }
      const attempt: Attempt = { key: context.key, payload: { ...payload, beneficiary_ids: [] } };
      // Require the exact stored envelope, including its owner and version.
      if (stored !== JSON.stringify({ version: 1, actor: coordinatorId, ...attempt })) {
        transition({ status: "blocked", reason: "reconcile" });
        return;
      }
      setFields(payload);
      transition({ status: "unknown", attempt });
    } catch {
      transition({ status: "blocked", reason: "storage" });
    }
  }, [coordinatorId, marker, transition]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active && current.current.status === "checking") restore();
    });
    return () => {
      active = false;
    };
  }, [restore]);

  useEffect(() => {
    const { data: { subscription } } = getSupabaseBrowserClient().auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_OUT" && (!session || session.user.id === coordinatorId)) return;
      sessionEnded.current = true;
      if (event === "SIGNED_OUT") {
        try {
          sessionStorage.removeItem(marker);
        } catch {
          // The browser may deny storage access even during sign-out.
        }
      }
      setFields(emptyFields);
      transition({ status: "blocked", reason: "session" });
    });
    return () => subscription.unsubscribe();
  }, [coordinatorId, marker, transition]);

  function clearAttempt(attempt: Attempt) {
    try {
      if (sessionStorage.getItem(marker) === serialize(attempt)) sessionStorage.removeItem(marker);
      return sessionStorage.getItem(marker) === null;
    } catch {
      return false;
    }
  }

  function retryStorage() {
    const state = current.current;
    if (state.status === "blocked" && state.reason === "storage") restore();
    if ((state.status === "confirmed" || state.status === "rejected") && !state.markerCleared) {
      transition({ ...state, markerCleared: clearAttempt(state.attempt) });
    }
  }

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
      if (sessionEnded.current) return;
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

    if (sessionEnded.current) return;

    let attempt: Attempt;
    try {
      const stored = sessionStorage.getItem(marker);
      if (state.status === "unknown") {
        if (stored !== serialize(state.attempt)) {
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
        sessionStorage.setItem(marker, serialize(attempt));
        if (sessionStorage.getItem(marker) !== serialize(attempt)) {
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
    if (sessionEnded.current) return;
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

    const markerCleared = clearAttempt(attempt);
    if (result.outcome === "confirmed") {
      refreshDistributionReads();
      setFields(emptyFields);
      transition({
        status: "confirmed",
        result,
        attempt,
        markerCleared,
        recovered: state.status === "unknown" || result.data.replayed,
      });
    } else {
      transition({ status: "rejected", result, attempt, markerCleared });
    }
  }

  return { coordinatorId, fields, phase, updateFields, review, edit, startAnother, submit, retryStorage };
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
