import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

import { ActivityPanels } from "@/src/features/dashboard/components/ActivityPanels";
import { DashboardHero } from "@/src/features/dashboard/components/DashboardHero";
import { HowItWorks } from "@/src/features/dashboard/components/HowItWorks";
import { ModuleCards } from "@/src/features/dashboard/components/ModuleCards";

// The workspace landing page waits for a verified staff session.
export const instant = false;

export const metadata: Metadata = {
  title: "Dashboard",
};

export default async function DashboardPage() {
  await requireRouteAccess(ROUTES.dashboard);
  return (
    <div className="space-y-16">
      <DashboardHero />
      <ModuleCards />
      <HowItWorks />
      <ActivityPanels />
    </div>
  );
}
