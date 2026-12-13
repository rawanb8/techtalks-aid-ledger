import { isRecord, isUuid } from "./distribution-creation.ts";
import { assignmentStatuses, parseRound, type AssignReceipt } from "./round-assignment.ts";

export type RoundManagementRequest =
  | { action: "transition"; round_id: string; status: AssignReceipt["round"]["status"] }
  | { action: "create_item"; round_id: string; item_name: string; quantity_per_family: number }
  | {
      action: "update_item";
      round_id: string;
      item_id: string;
      item_name: string;
      quantity_per_family: number;
    }
  | { action: "delete_item"; round_id: string; item_id: string };
export interface RoundItem {
  id: string;
  round_id: string;
  item_name: string;
  quantity_per_family: number;
}
type Round = AssignReceipt["round"];
export type RoundManagementResult =
  { round: Round } | { round: Round; item: RoundItem } | { round: Round; removed_item_id: string };
export type RoundManagementCode =
  | "INVALID_INPUT"
  | "SIGN_IN_REQUIRED"
  | "FORBIDDEN"
  | "ROUND_NOT_FOUND"
  | "ITEM_NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "ROUND_TRANSITION_NOT_ALLOWED"
  | "ROUND_ITEMS_LOCKED"
  | "ITEM_ALREADY_EXISTS"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "INTERNAL"
  | "SERVICE_UNAVAILABLE";
export type RoundManagementResponse =
  | { success: true; data: RoundManagementResult }
  | { success: false; error: { code: RoundManagementCode; message: string } };

export const isItemQuantity = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 2147483647;
export const isItemName = (value: unknown): value is string =>
  typeof value === "string" &&
  Array.from(value).length <= 100 &&
  value.trim().length > 0 &&
  !/[\u0000-\u001f\u007f-\u009f]/.test(value);

export function parseRoundManagementInput(value: unknown): RoundManagementRequest | null {
  if (!isRecord(value) || !isUuid(value.round_id)) return null;
  const round_id = value.round_id.toLowerCase();
  const exact = (keys: string[]) =>
    Object.keys(value).length === keys.length && Object.keys(value).every((k) => keys.includes(k));
  if (
    value.action === "transition" &&
    exact(["action", "round_id", "status"]) &&
    typeof value.status === "string" &&
    assignmentStatuses.includes(value.status as Round["status"])
  )
    return { action: "transition", round_id, status: value.status as Round["status"] };
  if (
    value.action === "delete_item" &&
    exact(["action", "round_id", "item_id"]) &&
    isUuid(value.item_id)
  )
    return { action: "delete_item", round_id, item_id: value.item_id.toLowerCase() };
  if (
    (value.action === "create_item" || value.action === "update_item") &&
    exact(
      value.action === "create_item"
        ? ["action", "round_id", "item_name", "quantity_per_family"]
        : ["action", "round_id", "item_id", "item_name", "quantity_per_family"],
    ) &&
    isItemName(value.item_name) &&
    isItemQuantity(value.quantity_per_family)
  ) {
    const fields = {
      round_id,
      item_name: value.item_name.replace(/^ +| +$/g, ""),
      quantity_per_family: value.quantity_per_family,
    };
    if (value.action === "create_item") return { action: "create_item", ...fields };
    if (isUuid(value.item_id))
      return { action: "update_item", ...fields, item_id: value.item_id.toLowerCase() };
  }
  return null;
}

/** Return only validated fields; mutation receipts never replace current report counts. */
export function parseRoundManagementResult(
  value: unknown,
  input: RoundManagementRequest,
): RoundManagementResult | null {
  if (!isRecord(value)) return null;
  const round = parseRound(value.round);
  if (!round || round.id !== input.round_id) return null;
  if (input.action === "transition") return round.status === input.status ? { round } : null;
  if (round.status !== "planned") return null;
  if (input.action === "delete_item")
    return value.removed_item_id === input.item_id
      ? { round, removed_item_id: input.item_id }
      : null;
  const item = value.item;
  if (
    !isRecord(item) ||
    !isUuid(item.id) ||
    item.round_id !== round.id ||
    item.item_name !== input.item_name ||
    item.quantity_per_family !== input.quantity_per_family ||
    (input.action === "update_item" && item.id !== input.item_id)
  )
    return null;
  return {
    round,
    item: {
      id: item.id,
      round_id: round.id,
      item_name: input.item_name,
      quantity_per_family: input.quantity_per_family,
    },
  };
}

export const roundManagementMessages: Record<RoundManagementCode, string> = {
  INVALID_INPUT: "Review the round, action and item values.",
  SIGN_IN_REQUIRED: "Your session has expired. Sign in again.",
  FORBIDDEN: "Only coordinators can manage rounds and aid items.",
  ROUND_NOT_FOUND: "This distribution round no longer exists.",
  ITEM_NOT_FOUND: "This aid item no longer exists in the selected round.",
  METHOD_NOT_ALLOWED: "Use POST for this operation.",
  ROUND_TRANSITION_NOT_ALLOWED: "This round cannot make the requested status change.",
  ROUND_ITEMS_LOCKED: "Aid items can only be changed while the round is planned.",
  ITEM_ALREADY_EXISTS: "An item with this name already exists in the round.",
  PAYLOAD_TOO_LARGE: "The request exceeds 64 KiB.",
  RATE_LIMITED: "Too many requests. Wait before retrying.",
  INTERNAL: "The outcome could not be verified. Refresh stored state before trying again.",
  SERVICE_UNAVAILABLE: "The service is unavailable. Refresh stored state before trying again.",
};
