import type { Metadata } from "next";

import { ModulePlaceholder } from "@/src/components/layout/ModulePlaceholder";

export const metadata: Metadata = {
  title: "Reports",
};

export default function ReportsPage() {
  return <ModulePlaceholder moduleId="reports" />;
}
