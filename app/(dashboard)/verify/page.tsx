import type { Metadata } from "next";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

export const metadata: Metadata = {
  title: "QR Verification",
};

export default function VerifyPage() {
  return (
    <ModulePlaceholder
      moduleId="verify"
      imageSrc="/images/aid-handover.webp"
      imageAlt="A volunteer hands a parcel to a smiling woman at a distribution point."
    />
  );
}
