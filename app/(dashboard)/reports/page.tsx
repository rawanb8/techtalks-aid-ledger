import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";
import { ReportsScreen } from "@/src/features/reporting/ReportsScreen";
import { loadRoundReport } from "@/src/features/reporting/report-source";
import { isUuid } from "@/supabase/functions/_shared/distribution-creation";

// This page waits for the coordinator role check before rendering.
export const instant = false;

export const metadata: Metadata = {
  title: "Reports",
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams?: Promise<{ round_id?: string | string[] }>;
} = {}) {
  await requireRouteAccess(ROUTES.reports);
  const roundId = (await searchParams)?.round_id;
  if (roundId === undefined) return <ReportsScreen result={{ status: "unselected" }} />;
  if (!isUuid(roundId)) return <ReportsScreen result={{ status: "not-found" }} />;
  return <ReportsScreen key={roundId} result={await loadRoundReport(roundId.toLowerCase())} />;
}
