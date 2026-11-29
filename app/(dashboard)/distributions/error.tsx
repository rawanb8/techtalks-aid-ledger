"use client";

import { Alert } from "@/src/components/ui/Alert";
import { Button } from "@/src/components/ui/Button";
import { PageHeader } from "@/src/components/ui/PageHeader";
import { DistributionFrame } from "@/src/features/distributions/components/DistributionFrame";

/** The session provider lives above this boundary, so retry preserves the plan and round data. */
export default function DistributionError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <DistributionFrame feedback={false}>
      <PageHeader title="Unable to display this distribution page" className="[&_h1]:text-3xl" />
      <Alert tone="danger">Try again, or return to distributions to continue.</Alert>
      <Button className="mt-4" onClick={retry}>
        Try again
      </Button>
    </DistributionFrame>
  );
}
