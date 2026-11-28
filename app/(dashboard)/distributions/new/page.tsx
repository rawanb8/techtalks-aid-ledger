import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";
import { DistributionCreation } from "@/src/features/distributions/components/DistributionCreation";

export const instant = false;
export const metadata: Metadata = { title: "Create distribution round" };
export default async function CreateDistributionPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string }>;
}) {
  await requireRouteAccess(ROUTES.distributions);
  const { step } = await searchParams;
  return (
    <DistributionCreation step={step === "households" || step === "review" ? step : "details"} />
  );
}
