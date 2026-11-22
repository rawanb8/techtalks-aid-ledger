import type { Metadata } from "next";

import { ActivityPanels } from "@/src/features/dashboard/components/ActivityPanels";
import { DashboardHero } from "@/src/features/dashboard/components/DashboardHero";
import { HowItWorks } from "@/src/features/dashboard/components/HowItWorks";
import { ModuleCards } from "@/src/features/dashboard/components/ModuleCards";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DashboardPage() {
  return (
    <div className="space-y-16">
      <DashboardHero />
      <ModuleCards />
      <HowItWorks />
      <ActivityPanels />
    </div>
  );
}
