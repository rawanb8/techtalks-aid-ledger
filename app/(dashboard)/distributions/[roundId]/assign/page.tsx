import type { Metadata } from "next";
import { ActionLink } from "@/src/components/ui/ActionLink";
import { PageHeader } from "@/src/components/ui/PageHeader";
import { ROUTES } from "@/src/config/routes";
<<<<<<< HEAD
import { LiveBeneficiaryAssignment } from "@/src/features/distributions/components/LiveBeneficiaryAssignment";
=======
import { requireRouteAccess } from "@/src/lib/auth/server";
>>>>>>> origin/main

export const instant = false;
export const metadata: Metadata = { title: "Assign beneficiaries" };
export default async function DistributionAssignmentPage() {
  await requireRouteAccess(ROUTES.distributions);
<<<<<<< HEAD
  const { roundId } = await params;
  return <LiveBeneficiaryAssignment roundId={roundId} />;
=======
  return (
    <PageHeader
      title="Assignment unavailable"
      description="Household assignment is not available yet."
      actions={<ActionLink href={ROUTES.distributions}>Back to distributions</ActionLink>}
    />
  );
>>>>>>> origin/main
}
