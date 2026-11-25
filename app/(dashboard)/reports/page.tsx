import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

export const metadata: Metadata = {
  title: "Reports",
};

export default async function ReportsPage() {
  await requireRouteAccess(ROUTES.reports);
  return <ModulePlaceholder moduleId="reports" />;
}
