import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

import { DistributionList } from "@/src/features/distributions/components/DistributionList";

export const metadata: Metadata = {
  title: "Distributions",
};

export default async function DistributionsPage() {
  await requireRouteAccess(ROUTES.distributions);
  return <DistributionList />;
}
