"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isRecord, isUuid } from "../../../supabase/functions/_shared/distribution-creation";
import type {
  BeneficiaryRegistrationData,
  BeneficiaryRegistrationRequest,
} from "../../types/beneficiary-registration";
import { cancelRegistration, recoverRegistration, registerBeneficiary } from "./registration-api";

type Attempt = { version: 1; actor: string; key: string; payloadHash: string };
type RecoveryState =
  | { status: "checking" | "ready" }
  | { status: "unresolved"; message: string; reference: string }
  | { status: "blocked" | "error"; message: string }
  | { status: "pending" }
  | { status: "cancelled" }
  | { status: "saved"; data: BeneficiaryRegistrationData; cleanupMessage?: string };

const unresolvedMessage =
  "An interrupted registration needs reconciliation. Check its status before starting another household. To retry, re-enter the original details exactly.";

/** Only an actor/key and a key-salted payload digest persist. Household fields and QR stay in memory. */
export function useRegistrationRecovery(actorId: string) {
  const marker = `aidledger:registration:pending:${actorId}`;
  const receiptMarker = `aidledger:registration:receipt:${actorId}`;
  const [receiptAvailable, setReceiptAvailable] = useState(false);
  const [state, setState] = useState<RecoveryState>({ status: "checking" });
  const attempt = useRef<Attempt | null>(null);
  const busy = useRef(false);
  const active = useRef(false);

  const restore = useCallback(() => {
    try {
      setReceiptAvailable(localStorage.getItem(receiptMarker) !== null);
      const raw = localStorage.getItem(marker);
      if (raw === null) {
        attempt.current = null;
        setState({ status: "ready" });
        return;
      }
      const value: unknown = JSON.parse(raw);
      if (
        !isRecord(value) ||
        value.version !== 1 ||
        value.actor !== actorId ||
        !isUuid(value.key) ||
        typeof value.payloadHash !== "string" ||
        !/^[0-9a-f]{64}$/.test(value.payloadHash) ||
        Object.keys(value).length !== 4
      ) {
        throw new Error("Invalid recovery marker");
      }
      attempt.current = value as Attempt;
      if (localStorage.getItem(receiptMarker) === raw) {
        localStorage.removeItem(marker);
        attempt.current = null;
        setState({ status: "ready" });
        return;
      }
      setState({ status: "unresolved", message: unresolvedMessage, reference: value.key });
    } catch {
      attempt.current = null;
      setState({
        status: "blocked",
        message:
          "Recovery storage is unavailable or damaged. Restore browser storage and check again. Ask a coordinator to reconcile the interrupted registration if this continues.",
      });
    }
  }, [actorId, marker, receiptMarker]);

  useEffect(() => {
    active.current = true;
    queueMicrotask(() => {
      if (active.current) restore();
    });
    return () => {
      active.current = false;
    };
  }, [marker, restore]);

  async function run(
    payload?: BeneficiaryRegistrationRequest,
    savedReceipt = false,
    cancelling = false,
  ) {
    if (busy.current) return;
    busy.current = true;
    setState({ status: "pending" });
    try {
      if (!navigator.locks)
        throw new Error(
          "Use a current browser with secure site storage to register safely across tabs.",
        );
      await navigator.locks.request(marker, async () => {
        const raw = localStorage.getItem(marker);
        let current = attempt.current;
        if (savedReceipt) {
          const saved: unknown = JSON.parse(localStorage.getItem(receiptMarker) ?? "null");
          if (raw !== null || !isRecord(saved) || saved.actor !== actorId || !isUuid(saved.key)) {
            restore();
            return;
          }
          const response = await recoverRegistration({ actorId, requestKey: saved.key });
          if (active.current)
            setState(
              response.success
                ? { status: "saved", data: response.data }
                : {
                    status: "error",
                    message:
                      "The previously verified receipt is unavailable. Try viewing it again or ask a coordinator for help. Its successful registration remains resolved.",
                  },
            );
          return;
        }
        if (
          (raw !== null && (!current || raw !== JSON.stringify(current))) ||
          (current && raw === null)
        ) {
          restore();
          return;
        }
        if (!current && !payload) {
          restore();
          return;
        }
        const fresh = !current;
        const key = current?.key ?? crypto.randomUUID();
        if (payload) {
          const bytes = new TextEncoder().encode(
            JSON.stringify([key, payload.family_name, payload.area, payload.phone ?? null]),
          );
          const digest = await crypto.subtle.digest("SHA-256", bytes);
          const payloadHash = Array.from(new Uint8Array(digest), (value) =>
            value.toString(16).padStart(2, "0"),
          ).join("");
          if (current && current.payloadHash !== payloadHash)
            throw new Error(
              "These details differ from the interrupted registration. Re-enter its original details or check its status. If you have forgotten them, use Get recovery help.",
            );
          current ??= { version: 1, actor: actorId, key, payloadHash };
          // Persist only at the final, validated submission action, before the first POST.
          localStorage.setItem(marker, JSON.stringify(current));
          attempt.current = current;
          if (localStorage.getItem(marker) !== JSON.stringify(current))
            throw new Error(
              "Could not preserve the registration key. Restore browser storage before continuing.",
            );
        }
        if (!current) return;
        const context = { actorId, requestKey: current.key };
        const response = cancelling
          ? await cancelRegistration(context)
          : payload
            ? await registerBeneficiary(payload, context)
            : await recoverRegistration(context);
        if (!response.success && response.outcome === "cancelled") {
          // GET can recover a lost cancellation response. Only the exact validated
          // actor/key resolution can release this marker, never a 404 or timeout.
          if (localStorage.getItem(marker) !== JSON.stringify(current)) {
            if (active.current) restore();
            return;
          }
          localStorage.removeItem(marker);
          attempt.current = null;
          if (active.current) setState({ status: "cancelled" });
          return;
        }
        if (response.success) {
          // Clear even after navigation. A verified receipt resolves this attempt.
          // A separate reference permits deliberate receipt access on a fresh page.
          let cleanupMessage: string | undefined;
          try {
            if (localStorage.getItem(marker) !== JSON.stringify(current)) {
              if (active.current) restore();
              return;
            }
            // Receipt-reference storage is optional. Clearing the pending marker takes priority.
            try {
              localStorage.setItem(receiptMarker, JSON.stringify(current));
            } catch {
              /* Storage may be full. */
            }
            localStorage.removeItem(marker);
            attempt.current = null;
          } catch {
            cleanupMessage =
              "Registration succeeded. Restore browser storage, then use Register another household to finish clearing the resolved request.";
          }
          if (active.current) {
            setReceiptAvailable(!cleanupMessage);
            setState({ status: "saved", data: response.data, cleanupMessage });
          }
          return;
        }
        if (localStorage.getItem(marker) !== JSON.stringify(current)) {
          if (active.current) restore();
          return;
        }
        // Holding the cross-tab lock through the request makes a fresh, definitive
        // rejection safe to release. Rejections of older/retried keys stay unresolved.
        if (fresh && (response.outcome === "rejected" || response.outcome === "not-sent")) {
          localStorage.removeItem(marker);
          attempt.current = null;
          if (active.current) setState({ status: "error", message: response.error });
          return;
        }
        if (active.current)
          setState({ status: "unresolved", message: response.error, reference: current.key });
      });
    } catch (error) {
      if (active.current) {
        const message =
          error instanceof Error
            ? error.message
            : "Registration recovery is unavailable. Restore your connection and try again.";
        setState(
          attempt.current
            ? { status: "unresolved", message, reference: attempt.current.key }
            : { status: "blocked", message },
        );
      }
    } finally {
      busy.current = false;
    }
  }

  async function startAnother() {
    if (busy.current || (state.status !== "saved" && state.status !== "cancelled")) return false;
    try {
      if (!navigator.locks) return false;
      return await navigator.locks.request(marker, () => {
        const raw = localStorage.getItem(marker);
        if (raw !== null) {
          if (!attempt.current || raw !== JSON.stringify(attempt.current)) {
            restore();
            return false;
          }
          localStorage.removeItem(marker);
          attempt.current = null;
        }
        setState({ status: "ready" });
        return true;
      });
    } catch {
      setState({
        status: "blocked",
        message: "Restore browser storage before starting another registration.",
      });
      return false;
    }
  }

  return {
    state,
    receiptAvailable,
    submit: (payload: BeneficiaryRegistrationRequest) => run(payload),
    check: () => run(),
    cancel: () => run(undefined, false, true),
    checkSaved: () => run(undefined, true),
    restore,
    startAnother,
  };
}
