import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";
import { AuthoritativeDistributionDetails } from "@/src/features/distributions/components/AuthoritativeDistributionDetails";

export const instant = false;
export const metadata: Metadata = { title: "Distribution details" };
export default async function DistributionDetailsPage({
  params,
}: {
  params: Promise<{ roundId: string }>;
}) {
  await requireRouteAccess(ROUTES.distributions);
  const { roundId } = await params;
  return <AuthoritativeDistributionDetails roundId={roundId} />;
}
