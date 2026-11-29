import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";
import { ActionLink } from "@/src/components/ui/ActionLink";
import { ROUTES } from "@/src/config/routes";

// Wait for the verified staff session before rendering this page.
export const instant = false;

export const metadata: Metadata = {
  title: "Beneficiaries",
};

export default async function BeneficiariesPage() {
  await requireRouteAccess(ROUTES.beneficiaries);
  return (
    <ModulePlaceholder
      moduleId="beneficiaries"
      imageSrc="/images/family-pickup.webp"
      imageAlt="A father and daughter walk home from a distribution centre with their parcel."
      actions={
        <ActionLink href={ROUTES.registerHousehold} variant="primary" arrow>
          Register beneficiary
        </ActionLink>
      }
    />
  );
}
