import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

<<<<<<< HEAD
import { DistributionHome } from "@/src/features/distributions/components/DistributionHome";
=======
import { AuthoritativeDistributionList } from "@/src/features/distributions/components/AuthoritativeDistributionList";
>>>>>>> origin/main

// This page waits for the coordinator role check before rendering.
export const instant = false;

export const metadata: Metadata = {
  title: "Distributions",
};

export default async function DistributionsPage() {
  await requireRouteAccess(ROUTES.distributions);
<<<<<<< HEAD
  return <DistributionHome />;
=======
  return <AuthoritativeDistributionList />;
>>>>>>> origin/main
}
