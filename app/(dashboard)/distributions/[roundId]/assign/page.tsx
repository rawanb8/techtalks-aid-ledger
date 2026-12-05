import type { Metadata } from "next";
import { ActionLink } from "@/src/components/ui/ActionLink";
import { PageHeader } from "@/src/components/ui/PageHeader";
import { ROUTES } from "@/src/config/routes";
import { requireRouteAccess } from "@/src/lib/auth/server";

export const instant = false;
export const metadata: Metadata = { title: "Assign beneficiaries" };
export default async function DistributionAssignmentPage() {
  await requireRouteAccess(ROUTES.distributions);
  return (
    <PageHeader
      title="Assignment unavailable"
      description="Household assignment is not available yet."
      actions={<ActionLink href={ROUTES.distributions}>Back to distributions</ActionLink>}
    />
  );
}
