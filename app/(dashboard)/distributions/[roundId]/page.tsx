import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";
<<<<<<< HEAD
import { StoredDistributionDetails } from "@/src/features/distributions/components/StoredDistributionDetails";
import { CreationNotice } from "@/src/features/distributions/components/CreationNotice";
=======
import { AuthoritativeDistributionDetails } from "@/src/features/distributions/components/AuthoritativeDistributionDetails";
>>>>>>> origin/main

export const instant = false;
export const metadata: Metadata = { title: "Distribution details" };
export default async function DistributionDetailsPage({
  params,
}: {
  params: Promise<{ roundId: string }>;
}) {
  await requireRouteAccess(ROUTES.distributions);
  const { roundId } = await params;
<<<<<<< HEAD
  return (
    <>
      <CreationNotice />
      <StoredDistributionDetails roundId={roundId} />
    </>
  );
=======
  return <AuthoritativeDistributionDetails roundId={roundId} />;
>>>>>>> origin/main
}
