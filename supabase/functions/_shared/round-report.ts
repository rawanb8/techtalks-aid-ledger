import { isRecord, isUuid } from "./distribution-creation.ts";
import { parseRound, parseStats, type AssignReceipt } from "./round-assignment.ts";
import type { RoundStats } from "./round-stats.ts";

export interface RoundReportRequest {
  round_id: string;
}
export interface RoundReport {
  round: AssignReceipt["round"];
  stats: RoundStats;
}
export type RoundReportErrorCode =
  | "INVALID_INPUT"
  | "SIGN_IN_REQUIRED"
  | "FORBIDDEN"
  | "ROUND_NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "RATE_LIMITED"
  | "INTERNAL"
  | "SERVICE_UNAVAILABLE";
export type RoundReportResponse =
  | { success: true; data: RoundReport }
  | { success: false; error: { code: RoundReportErrorCode; message: string } };

export function parseReportQuery(query: URLSearchParams): RoundReportRequest | null {
  const ids = query.getAll("round_id");
  if (query.size !== 1 || ids.length !== 1 || !isUuid(ids[0])) return null;
  return { round_id: ids[0].toLowerCase() };
}

/** Copy approved fields only; never forward a raw RPC result to the caller. */
export function parseRoundReport(value: unknown, roundId: string): RoundReport | null {
  if (!isRecord(value)) return null;
  const round = parseRound(value.round),
    stats = parseStats(value.stats);
  if (!round || round.id !== roundId || !stats) return null;
  return { round, stats };
}

export const reportMessages: Record<RoundReportErrorCode, string> = {
  INVALID_INPUT: "Provide exactly one valid round_id and no other input.",
  SIGN_IN_REQUIRED: "Your session has expired. Sign in again.",
  FORBIDDEN: "Only coordinators can view round reports.",
  ROUND_NOT_FOUND: "This distribution round no longer exists.",
  METHOD_NOT_ALLOWED: "Use GET for this operation.",
  RATE_LIMITED: "Too many requests. Wait before retrying.",
  INTERNAL: "The report could not be verified. Refresh to try again.",
  SERVICE_UNAVAILABLE: "The report service is unavailable. Try again later.",
};
