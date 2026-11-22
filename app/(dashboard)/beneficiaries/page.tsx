import type { Metadata } from "next";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";
import { ActionLink } from "@/src/components/ui/ActionLink";
import { ROUTES } from "@/src/config/routes";

export const metadata: Metadata = {
  title: "Beneficiaries",
};

export default function BeneficiariesPage() {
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
