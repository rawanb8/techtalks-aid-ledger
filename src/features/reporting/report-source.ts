import "server-only";

import { interpretRoundReport, type ReportResult } from "./report";

type ReportSource = (
  roundId: string,
) => Promise<
  { status: "response"; payload: unknown } | { status: "unavailable" | "not-found" | "error" }
>;

// AID-180 / AID-189 will supply the authorized API-12 read described in AID-188.
const readRoundReport: ReportSource = async () => ({ status: "unavailable" });

export async function loadRoundReport(roundId: string): Promise<ReportResult> {
  const result = await readRoundReport(roundId);
  return result.status === "response" ? interpretRoundReport(result.payload, roundId) : result;
}
