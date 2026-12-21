import { isRecord, isUuid } from "../../../supabase/functions/_shared/distribution-creation";
import {
  isItemName,
  isItemQuantity,
  parseRoundManagementInput,
  parseRoundManagementResult,
  roundManagementMessages,
  type RoundItem,
  type RoundManagementCode,
} from "../../../supabase/functions/_shared/round-management";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import {
  createDistributionReadAdapter,
  DistributionReadError,
  getVerifiedStaffRole,
  type DistributionReadAdapter,
} from "./distribution-read";
import type { DistributionRound } from "./types";

export interface AidItemSnapshot {
  round: DistributionRound;
  items: readonly RoundItem[];
}
export interface AidItemReadAdapter extends Pick<DistributionReadAdapter, "subscribeToSession"> {
  load(roundId: string, signal: AbortSignal): Promise<AidItemSnapshot | null>;
}

export function createAidItemReadAdapter(getClient = getSupabaseBrowserClient): AidItemReadAdapter {
  const rounds = createDistributionReadAdapter(getClient);
  return {
    subscribeToSession: rounds.subscribeToSession,
    async load(roundId, signal) {
      if (!isUuid(roundId)) throw new DistributionReadError("invalid-round-id");
      const client = getClient();
      if ((await getVerifiedStaffRole(client, signal)) !== "coordinator")
        throw new DistributionReadError("forbidden");
      async function readItems() {
        const items: RoundItem[] = [];
        let total: number | undefined;
        // Read every page: Supabase's default row cap must not hide items or duplicates.
        do {
          const { data, error, count } = await client
            .from("round_items")
            .select("id,round_id,item_name,quantity_per_family", { count: "exact" })
            .eq("round_id", roundId.toLowerCase())
            .order("item_name")
            .order("id")
            .range(items.length, items.length + 99)
            .abortSignal(signal);
          signal.throwIfAborted();
          if (
            error ||
            !Array.isArray(data) ||
            count === null ||
            !Number.isSafeInteger(count) ||
            count < 0 ||
            (total !== undefined && total !== count)
          )
            throw new DistributionReadError("request-failed");
          total = count;
          for (const row of data) {
            if (
              !isRecord(row) ||
              !isUuid(row.id) ||
              row.round_id !== roundId.toLowerCase() ||
              !isItemName(row.item_name) ||
              !isItemQuantity(row.quantity_per_family) ||
              items.some((item) => item.id === row.id)
            )
              throw new DistributionReadError("request-failed");
            items.push({
              id: row.id,
              round_id: row.round_id,
              item_name: row.item_name,
              quantity_per_family: row.quantity_per_family,
            });
          }
          if (items.length > total || (data.length === 0 && items.length < total))
            throw new DistributionReadError("request-failed");
        } while (items.length < total);
        return items;
      }
      // Independent authorized reads; keep both role checks around the snapshot.
      const [round, items] = await Promise.all([rounds.detail(roundId, signal), readItems()]);
      if ((await getVerifiedStaffRole(client, signal)) !== "coordinator")
        throw new DistributionReadError("forbidden");
      return round ? { round, items } : null;
    },
  };
}
export const aidItemReadAdapter = createAidItemReadAdapter();

export function validateAidItem(
  name: string,
  quantity: string,
  items: readonly RoundItem[],
  editingId?: string,
) {
  const errors: { name?: string; quantity?: string } = {};
  const normalized = name.replace(/^ +| +$/g, "");
  if (!isItemName(name))
    errors.name = "Enter an item name of 1 to 100 characters without control characters.";
  else if (items.some((item) => item.id !== editingId && item.item_name === normalized))
    errors.name = roundManagementMessages.ITEM_ALREADY_EXISTS;
  if (!/^\d+$/.test(quantity) || !isItemQuantity(Number(quantity)))
    errors.quantity = "Enter a whole number from 1 to 2147483647.";
  return { errors, name: normalized, quantity: Number(quantity) };
}

export type AidItemWriteResult =
  | { outcome: "confirmed" }
  | { outcome: "rejected"; code: RoundManagementCode }
  | { outcome: "unknown" };
const rejectionStatuses: Partial<Record<RoundManagementCode, number>> = {
  INVALID_INPUT: 400,
  SIGN_IN_REQUIRED: 401,
  FORBIDDEN: 403,
  ROUND_NOT_FOUND: 404,
  ITEM_NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  ROUND_ITEMS_LOCKED: 409,
  ITEM_ALREADY_EXISTS: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
};

export async function mutateAidItem(value: unknown): Promise<AidItemWriteResult> {
  const input = parseRoundManagementInput(value);
  if (!input || input.action === "transition")
    return { outcome: "rejected", code: "INVALID_INPUT" };
  try {
    const client = getSupabaseBrowserClient();
    // The Edge Function verifies identity and role. Avoid a duplicate Auth HTTP preflight.
    const auth = await client.auth.getSession();
    if (auth.error || !auth.data.session?.access_token)
      return { outcome: "rejected", code: "SIGN_IN_REQUIRED" };
    const result = await client.functions.invoke("manage-distribution-round", {
      method: "POST",
      body: input,
      timeout: 15_000,
    });
    if (
      !result.error &&
      result.response?.status === 200 &&
      isRecord(result.data) &&
      result.data.success === true &&
      parseRoundManagementResult(result.data.data, input)
    )
      return { outcome: "confirmed" };
    const response =
      result.error?.context instanceof Response ? result.error.context : result.response;
    if (response && response.status < 500) {
      const failure: unknown = await response.clone().json();
      if (
        isRecord(failure) &&
        failure.success === false &&
        isRecord(failure.error) &&
        typeof failure.error.code === "string" &&
        Object.hasOwn(rejectionStatuses, failure.error.code)
      ) {
        const code = failure.error.code as RoundManagementCode;
        if (rejectionStatuses[code] === response.status) return { outcome: "rejected", code };
      }
    }
  } catch {
    // Never replay a non-idempotent item write after a lost or malformed response.
  }
  return { outcome: "unknown" };
}
