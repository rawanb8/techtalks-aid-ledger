import type { Metadata } from "next";
import { ROUTES } from "@/src/config/routes";
import { LiveBeneficiaryAssignment } from "@/src/features/distributions/components/LiveBeneficiaryAssignment";
import { requireRouteAccess } from "@/src/lib/auth/server";

export const instant = false;
export const metadata: Metadata = { title: "Assign beneficiaries" };
export default async function DistributionAssignmentPage({
  params,
}: {
  params: Promise<{ roundId: string }>;
}) {
  await requireRouteAccess(ROUTES.distributions);
  const { roundId } = await params;
  return <LiveBeneficiaryAssignment roundId={roundId} />;
}
