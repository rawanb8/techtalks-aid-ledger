import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";

import { BeneficiaryDirectory } from "@/src/features/beneficiaries/BeneficiaryDirectory";
import { ROUTES } from "@/src/config/routes";

// Wait for the verified staff session before rendering this page.
export const instant = false;

export const metadata: Metadata = {
  title: "Beneficiaries",
};

export default async function BeneficiariesPage() {
  const { role, userId } = await requireRouteAccess(ROUTES.beneficiaries);
  return <BeneficiaryDirectory coordinatorId={role === "coordinator" ? userId : undefined} />;
}
