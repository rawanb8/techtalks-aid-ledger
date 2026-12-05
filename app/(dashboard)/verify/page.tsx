import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

// Wait for the verified staff session before rendering this page.
export const instant = false;

export const metadata: Metadata = {
  title: "QR Verification",
};

export default async function VerifyPage() {
  await requireRouteAccess(ROUTES.verify);
  return (
    <ModulePlaceholder
      moduleId="verify"
      imageSrc="/images/aid-handover.webp"
      imageAlt="A volunteer hands a parcel to a smiling woman at a distribution point."
    />
  );
}
