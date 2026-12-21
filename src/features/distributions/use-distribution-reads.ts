"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DistributionReadError,
  distributionReadAdapter,
  safeReadError,
  type AssignmentPageQuery,
  type DistributionListQuery,
  type DistributionReadAdapter,
} from "./distribution-read";
import type { DistributionRound } from "./types";
import {
  subscribeDistributionRefresh,
  type DistributionReadResource,
} from "./distribution-invalidation";

type ReadState<T> =
  | { status: "loading" | "not-found" }
  | { status: "success" | "empty"; data: T }
  | { status: "error"; error: DistributionReadError };

type ReadResult<T> = ReadState<T> & { retry: () => void; refresh: () => void };

export function useDistributionRead<T>(
  adapter: Pick<DistributionReadAdapter, "subscribeToSession">,
  load: (signal: AbortSignal) => Promise<ReadState<T>>,
  resource: DistributionReadResource = "rounds",
): ReadResult<T> {
  const [authAttempt, setAuthAttempt] = useState(0);
  const [readAttempt, setReadAttempt] = useState(0);
  useEffect(
    () => subscribeDistributionRefresh(() => setReadAttempt((attempt) => attempt + 1), resource),
    [resource],
  );
  const authRequest = useMemo(() => ({ adapter, authAttempt }), [adapter, authAttempt]);
  const [session, setSession] = useState<{
    request: typeof authRequest;
    error: DistributionReadError | null;
  }>();

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = adapter.subscribeToSession((authenticated) => {
        if (!active) return;
        setSession({
          request: authRequest,
          error: authenticated ? null : new DistributionReadError("unauthenticated"),
        });
      });
    } catch (error) {
      queueMicrotask(() => {
        if (active) setSession({ request: authRequest, error: safeReadError(error) });
      });
    }
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [adapter, authRequest]);

  const currentSession = session?.request === authRequest ? session : undefined;
  const request = useMemo(
    () => ({ session: currentSession, load, readAttempt }),
    [currentSession, load, readAttempt],
  );
  const [settled, setSettled] = useState<{ request: typeof request; state: ReadState<T> }>();

  useEffect(() => {
    if (!request.session || request.session.error) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function run() {
      try {
        const state = await request.load(signal);
        if (!signal.aborted) setSettled({ request, state });
      } catch (error) {
        if (!signal.aborted) {
          setSettled({ request, state: { status: "error", error: safeReadError(error) } });
        }
      }
    }

    void run();
    return () => controller.abort();
  }, [request]);

  const refresh = useCallback(() => {
    if (currentSession?.error) setAuthAttempt((attempt) => attempt + 1);
    else setReadAttempt((attempt) => attempt + 1);
  }, [currentSession]);

  // Key results to the current request so a changed query or auth event hides
  // prior data immediately, even before React runs the effect cleanup.
  if (currentSession?.error) {
    return { status: "error", error: currentSession.error, retry: refresh, refresh };
  }
  const state = settled?.request === request ? settled.state : { status: "loading" as const };
  return { ...state, retry: refresh, refresh };
}

function pageState<T extends { total: number }>(data: T): ReadState<T> {
  return { status: data.total === 0 ? "empty" : "success", data };
}

export function useDistributions(
  { search, status, sort, page }: DistributionListQuery = {},
  adapter: DistributionReadAdapter = distributionReadAdapter,
) {
  const load = useCallback(
    async (signal: AbortSignal) =>
      pageState(await adapter.list({ search, status, sort, page }, signal)),
    [adapter, search, status, sort, page],
  );
  return useDistributionRead(adapter, load);
}

export function useDistributionDetails(
  roundId: string,
  adapter: DistributionReadAdapter = distributionReadAdapter,
) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      const data = await adapter.detail(roundId, signal);
      return data ? { status: "success" as const, data } : { status: "not-found" as const };
    },
    [adapter, roundId],
  );
  return useDistributionRead<DistributionRound>(adapter, load);
}

export function useRoundBeneficiaries(
  roundId: string,
  { page, pageSize }: AssignmentPageQuery = {},
  adapter: DistributionReadAdapter = distributionReadAdapter,
) {
  const load = useCallback(
    async (signal: AbortSignal) =>
      pageState(await adapter.assignments(roundId, { page, pageSize }, signal)),
    [adapter, roundId, page, pageSize],
  );
  return useDistributionRead(adapter, load);
}
