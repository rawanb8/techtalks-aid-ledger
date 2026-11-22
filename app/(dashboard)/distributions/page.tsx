import type { Metadata } from "next";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

export const metadata: Metadata = {
  title: "Distributions",
};

export default function DistributionsPage() {
  return (
    <ModulePlaceholder
      moduleId="distributions"
      imageSrc="/images/packing-parcel.webp"
      imageAlt="Hands pack lentils, rice, oil, and canned food into a tote bag."
    />
  );
}
