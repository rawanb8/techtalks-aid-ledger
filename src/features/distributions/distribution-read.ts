import type { BeneficiaryStatus } from "../../types/beneficiary";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { DISTRIBUTION_STATUSES, type DistributionRound, type DistributionStatus } from "./types";

export type DistributionSort = "date-desc" | "date-asc" | "name-asc";

export interface DistributionListQuery {
  search?: string;
  status?: "all" | DistributionStatus;
  sort?: DistributionSort;
  page?: number;
}

export interface AssignmentPageQuery {
  page?: number;
  pageSize?: number;
}

export interface DistributionPage<T> {
  rows: readonly T[];
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
}

export interface RoundBeneficiaryAssignment {
  id: string;
  round_id: string;
  beneficiary_id: string;
  assigned_at: string;
  beneficiary: {
    id: string;
    family_name: string;
    area: string;
    status: BeneficiaryStatus;
  } | null;
  /** Null means no pickup is visible under the current session's RLS. */
  pickup: { id: string; picked_up_at: string } | null;
}

export interface RoundAssignmentPage extends DistributionPage<RoundBeneficiaryAssignment> {
  /** Set only when the authenticated caller can see every pickup for this round. */
  pickupVisibility?: "complete";
  /** Authorized whole-round totals, independent of the returned page. */
  pickupTotals?: { completed: number; pending: number };
}

export interface DistributionReadAdapter {
  /** Emits initial auth state and each change of authorization scope. */
  subscribeToSession(onChange: (authenticated: boolean) => void): () => void;
  list(
    query: DistributionListQuery,
    signal?: AbortSignal,
  ): Promise<DistributionPage<DistributionRound>>;
  detail(roundId: string, signal?: AbortSignal): Promise<DistributionRound | null>;
  assignments(
    roundId: string,
    query: AssignmentPageQuery,
    signal?: AbortSignal,
  ): Promise<RoundAssignmentPage>;
}

type ReadErrorCode = "invalid-round-id" | "unauthenticated" | "forbidden" | "request-failed";
const errorMessages: Record<ReadErrorCode, string> = {
  "invalid-round-id": "This distribution link is invalid.",
  unauthenticated: "Sign in to view distributions.",
  forbidden: "Your account does not have permission to view this distribution data.",
  "request-failed": "Distribution data could not be loaded. Try again.",
};

export class DistributionReadError extends Error {
  constructor(readonly code: ReadErrorCode) {
    super(errorMessages[code]);
  }
}

export function safeReadError(error: unknown): DistributionReadError {
  return error instanceof DistributionReadError
    ? error
    : new DistributionReadError("request-failed");
}

const roundProjection = "id,name,distribution_date,status";
const assignmentProjection =
  "id,round_id,beneficiary_id,assigned_at,beneficiary:beneficiaries(id,family_name,area,status),pickup:pickups(id,picked_up_at)";
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function getVerifiedStaffRole(
  client: ReturnType<typeof getSupabaseBrowserClient>,
  signal?: AbortSignal,
): Promise<"coordinator" | "volunteer" | null> {
  signal?.throwIfAborted();

  const { data: auth, error: authError } =
    await client.auth.getUser();

  signal?.throwIfAborted();

  if (authError || !auth.user) {
    return null;
  }

  const request = client
    .from("users")
    .select("id,role")
    .eq("id", auth.user.id);

  if (signal) request.abortSignal(signal);

  const { data: profile, error: profileError } =
    await request.maybeSingle();

  signal?.throwIfAborted();

  if (
    profileError ||
    !profile ||
    profile.id !== auth.user.id ||
    (profile.role !== "coordinator" &&
      profile.role !== "volunteer")
  ) {
    return null;
  }

  return profile.role;
}

async function readCompletedPickupCount(
  client: ReturnType<typeof getSupabaseBrowserClient>,
  roundId: string,
  signal?: AbortSignal,
): Promise<number | null> {
  signal?.throwIfAborted();

  const request = client
    .from("round_beneficiaries")
    .select("id,pickup:pickups!inner(id)", {
      count: "exact",
      head: true,
    })
    .eq("round_id", roundId);

  if (signal) request.abortSignal(signal);

  const { count, error } = await request;

  signal?.throwIfAborted();

  if (
    error ||
    count === null ||
    !Number.isSafeInteger(count) ||
    count < 0
  ) {
    return null;
  }

  return count;
}

function validateRoundId(id: string) {
  if (!uuidPattern.test(id)) throw new DistributionReadError("invalid-round-id");
}

function readError(status: number) {
  if (status === 401) return new DistributionReadError("unauthenticated");
  if (status === 403) return new DistributionReadError("forbidden");
  return new DistributionReadError("request-failed");
}

interface PageResponse<T> {
  data: T[] | null;
  count: number | null;
  status: number;
  error: { code: string } | null;
}

async function readPage<T>(
  requestedPage: number | undefined,
  pageSize: number,
  fetchPage: (from: number, to: number) => PromiseLike<PageResponse<T>>,
  signal?: AbortSignal,
): Promise<DistributionPage<T>> {
  const largestPage = Math.floor(2_147_483_647 / pageSize);
  let page = Number.isSafeInteger(requestedPage)
    ? Math.min(Math.max(1, requestedPage ?? 1), largestPage)
    : 1;

  // A rejected offset may omit the count. Read page one to recover the exact total.
  // Bound the number of requests if rows disappear concurrently.
  for (let attempt = 0; attempt < 3; attempt++) {
    signal?.throwIfAborted();
    const from = (page - 1) * pageSize;
    let response = await fetchPage(from, from + pageSize - 1);
    if (response.status === 416 && response.error?.code === "PGRST103" && page > 1) {
      signal?.throwIfAborted();
      response = await fetchPage(0, pageSize - 1);
      if (!response.error && response.count !== null && response.count > pageSize) {
        page = Math.ceil(response.count / pageSize);
        continue;
      }
      page = 1;
    }
    const { count, data, error, status } = response;
    if (error) throw readError(status);
    if (count === null || !Number.isSafeInteger(count) || count < 0 || data === null) {
      throw new DistributionReadError("request-failed");
    }

    const pageCount = Math.max(1, Math.ceil(count / pageSize));
    if (page <= pageCount) return { rows: data, total: count, page, pageSize, pageCount };
    page = pageCount;
  }

  throw new DistributionReadError("request-failed");
}

export function createDistributionReadAdapter(
  getClient: typeof getSupabaseBrowserClient = getSupabaseBrowserClient,
): DistributionReadAdapter {
  return {
    subscribeToSession(onChange) {
      let previousToken: string | null | undefined;
      const { data } = getClient().auth.onAuthStateChange((event, session) => {
        const token = session?.access_token ?? null;
        if (token === previousToken && event !== "USER_UPDATED") return;
        previousToken = token;
        onChange(token !== null);
      });
      return () => data.subscription.unsubscribe();
    },

    async list({ search, status, sort, page }, signal) {
      const client = getClient();
      const term = search?.trim();
      return readPage(
        page,
        15,
        (from, to) => {
          let query = client
            .from("distribution_rounds")
            .select(roundProjection, { count: "exact" });
          if (term) {
            // Escape regex metacharacters for a literal substring. PostgREST's LIKE
            // operators also translate asterisk into a wildcard.
            const pattern = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            query = query.filter("name", "imatch", pattern);
          }
          if (status && status !== "all" && DISTRIBUTION_STATUSES.includes(status)) {
            query = query.eq("status", status);
          }
          const request = query
            .order(sort === "name-asc" ? "name" : "distribution_date", {
              ascending: sort === "name-asc" || sort === "date-asc",
            })
            .order("id")
            .range(from, to);
          if (signal) request.abortSignal(signal);
          return request.overrideTypes<DistributionRound[], { merge: false }>();
        },
        signal,
      );
    },

    async detail(roundId, signal) {
      validateRoundId(roundId);
      const request = getClient()
        .from("distribution_rounds")
        .select(roundProjection)
        .eq("id", roundId);
      if (signal) request.abortSignal(signal);
      const { data, error, status } = await request
        .maybeSingle()
        .overrideTypes<DistributionRound, { merge: false }>();
      if (error) throw readError(status);
      return data;
    },

async assignments(roundId, { page, pageSize }, signal) {
  validateRoundId(roundId);

  const client = getClient();

  const size = Number.isSafeInteger(pageSize)
    ? Math.min(100, Math.max(1, pageSize ?? 25))
    : 25;

  const result = await readPage(
    page,
    size,
    (from, to) => {
      const request = client
        .from("round_beneficiaries")
        .select(assignmentProjection, { count: "exact" })
        .eq("round_id", roundId)
        .order("assigned_at")
        .order("id")
        .range(from, to);

      if (signal) request.abortSignal(signal);

      return request.overrideTypes<
        RoundBeneficiaryAssignment[],
        { merge: false }
      >();
    },
    signal,
  );

  try {
    const role = await getVerifiedStaffRole(client, signal);

    if (role !== "coordinator") {
      return result;
    }

    const completed = await readCompletedPickupCount(
      client,
      roundId,
      signal,
    );

    if (completed === null || completed > result.total) {
      return result;
    }

    const verifiedRole = await getVerifiedStaffRole(
      client,
      signal,
    );

    if (verifiedRole !== "coordinator") {
      return result;
    }

    return {
      ...result,
      pickupVisibility: "complete" as const,
      pickupTotals: {
        completed,
        pending: result.total - completed,
      },
    };
  } catch {
    signal?.throwIfAborted();
    return result;
  }
},
  };
}

export const distributionReadAdapter = createDistributionReadAdapter();
