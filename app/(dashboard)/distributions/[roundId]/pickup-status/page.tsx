import { ROUTES } from "@/src/config/routes";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { HistoricalPickupStatus } from "@/src/features/pickups/HistoricalPickupStatus";

export const instant = false;
export const metadata = { title: "Historical pickup status | AidLedger" };

export default async function HistoricalPickupStatusPage({
  params,
}: {
  params: Promise<{ roundId: string }>;
}) {
  // Distribution routes are coordinator-only. Enforce before rendering a scanner or lookup.
  const { userId } = await requireRouteAccess(ROUTES.distributions);
  const { roundId } = await params;
  return <HistoricalPickupStatus key={`${userId}:${roundId}`} userId={userId} roundId={roundId} />;
}
