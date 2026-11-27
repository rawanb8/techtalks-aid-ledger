import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

// This page waits for the coordinator role check before rendering.
export const instant = false;

export const metadata: Metadata = {
  title: "Duplicate Reviews",
};

export default async function DuplicatesPage() {
  await requireRouteAccess(ROUTES.duplicates);
  return <ModulePlaceholder moduleId="duplicates" />;
}
