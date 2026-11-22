import type { Metadata } from "next";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

export const metadata: Metadata = {
  title: "Duplicate Reviews",
};

export default function DuplicatesPage() {
  return <ModulePlaceholder moduleId="duplicates" />;
}
