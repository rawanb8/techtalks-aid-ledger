import { isRecord } from "../../../supabase/functions/_shared/distribution-creation";
import { parseRound, parseStats } from "../../../supabase/functions/_shared/round-assignment";
import type { AssignReceipt } from "../../../supabase/functions/_shared/round-assignment";
import type { RoundStats } from "../../../supabase/functions/_shared/round-stats";

export interface RoundReport {
  round: AssignReceipt["round"];
  stats: RoundStats;
}

export type ReportResult =
  | { status: "ready"; report: RoundReport }
  | { status: "unselected" | "not-found" | "error" | "unavailable" };

export function interpretRoundReport(value: unknown, roundId: string): ReportResult {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return { status: "error" };
  }
  const round = parseRound(value.data.round);
  const stats = parseStats(value.data.stats);
  if (!round || round.id.toLowerCase() !== roundId.toLowerCase() || !round.name.trim() || !stats) {
    return { status: "error" };
  }
  return { status: "ready", report: { round, stats } };
}
