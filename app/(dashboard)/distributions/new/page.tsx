import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";
import { ProtectedDistributionCreation } from "@/src/features/distributions/components/ProtectedDistributionCreation";

export const instant = false;
export const metadata: Metadata = { title: "Create distribution round" };
export default async function CreateDistributionPage() {
  const { userId } = await requireRouteAccess(ROUTES.distributions);
  return <ProtectedDistributionCreation coordinatorId={userId} />;
}
