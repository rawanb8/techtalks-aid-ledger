/**
 * AID-228: durable per-staff quotas for data-changing Edge Functions, backed by
 * public.consume_mutation_rate_limit (migration 20261220000500). The counter
 * stores only the staff id, the operation name and counts. Any database error
 * or unexpected shape throws, so the calling handler answers 503 and does no work.
 */
export type MutationOperation =
  | "register"
  | "review_duplicate"
  | "change_status"
  | "create_round"
  | "assign_round"
  | "manage_round"
  | "qr_retrieval";

export type RpcCaller = (
  fn: "consume_mutation_rate_limit",
  args: { p_actor: string; p_operation: MutationOperation },
) => PromiseLike<{ data: unknown; error: unknown }>;

/** The actor has no staff profile: the caller should answer 403, not 503. */
export class RateLimitForbidden extends Error {
  constructor() {
    super("forbidden");
  }
}

export type MutationRateLimit = (
  actor: string,
) => Promise<{ allowed: boolean; retryAfter: number }>;

export function durableMutationLimit(
  rpc: RpcCaller,
  operation: MutationOperation,
): MutationRateLimit {
  return async (actor) => {
    const { data, error } = await rpc("consume_mutation_rate_limit", {
      p_actor: actor,
      p_operation: operation,
    });
    if (
      typeof error === "object" &&
      error !== null &&
      (error as Record<string, unknown>).code === "AL403"
    )
      throw new RateLimitForbidden();
    if (error || typeof data !== "object" || data === null || Array.isArray(data))
      throw new Error("rate limiter unavailable");
    const { allowed, retry_after } = data as Record<string, unknown>;
    if (
      typeof allowed !== "boolean" ||
      typeof retry_after !== "number" ||
      !Number.isSafeInteger(retry_after) ||
      retry_after < 0 ||
      retry_after > 60
    )
      throw new Error("rate limiter unavailable");
    return { allowed, retryAfter: retry_after };
  };
}

/** Retry-After seconds for a refused call: a whole number from 1 to 60. */
export function retryAfterSeconds(retryAfter: number): string {
  return String(Math.min(60, Math.max(1, Math.ceil(retryAfter))));
}
