import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

// This page waits for the coordinator role check before rendering.
export const instant = false;

export const metadata: Metadata = {
  title: "Distributions",
};

export default async function DistributionsPage() {
  await requireRouteAccess(ROUTES.distributions);
  return (
    <ModulePlaceholder
      moduleId="distributions"
      imageSrc="/images/packing-parcel.webp"
      imageAlt="Hands pack lentils, rice, oil, and canned food into a tote bag."
    />
  );
}
