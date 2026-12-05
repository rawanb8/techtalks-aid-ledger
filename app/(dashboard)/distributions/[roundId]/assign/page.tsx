import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";
import { LiveBeneficiaryAssignment } from "@/src/features/distributions/components/LiveBeneficiaryAssignment";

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
