import { isRecord } from "../../../supabase/functions/_shared/distribution-creation";
import { parseRoundReport } from "../../../supabase/functions/_shared/round-report";
export type { RoundReport } from "../../../supabase/functions/_shared/round-report";
import type { RoundReport } from "../../../supabase/functions/_shared/round-report";

export type ReportResult =
  | { status: "ready"; report: RoundReport }
  | { status: "unselected" | "not-found" | "error" | "unavailable" };

export function interpretRoundReport(value: unknown, roundId: string): ReportResult {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return { status: "error" };
  }
  const report = parseRoundReport(value.data, roundId.toLowerCase());
  if (!report || !report.round.name.trim()) {
    return { status: "error" };
  }
  return { status: "ready", report };
}
