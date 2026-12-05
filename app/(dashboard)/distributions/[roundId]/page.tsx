import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";
import { StoredDistributionDetails } from "@/src/features/distributions/components/StoredDistributionDetails";
import { CreationNotice } from "@/src/features/distributions/components/CreationNotice";

export const instant = false;
export const metadata: Metadata = { title: "Distribution details" };
export default async function DistributionDetailsPage({
  params,
}: {
  params: Promise<{ roundId: string }>;
}) {
  await requireRouteAccess(ROUTES.distributions);
  const { roundId } = await params;
  return (
    <>
      <CreationNotice />
      <StoredDistributionDetails roundId={roundId} />
    </>
  );
}
