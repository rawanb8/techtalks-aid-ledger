import type { Metadata } from "next";
import { requireRouteAccess } from "@/src/lib/auth/server";
import { ROUTES } from "@/src/config/routes";

import { Alert } from "@/src/components/ui/Alert";
import { PageHeader } from "@/src/components/ui/PageHeader";
import { PickupVerification } from "@/src/features/pickups/PickupVerification";

// Wait for the verified staff session before rendering this page.
export const instant = false;

export const metadata: Metadata = {
  title: "QR Verification",
};

export default async function VerifyPage({
  searchParams,
}: {
  searchParams?: Promise<{ round_id?: string | string[] }>;
} = {}) {
  const { userId } = await requireRouteAccess(ROUTES.verify);
  if (process.env.AIDLEDGER_QR_PICKUP_ENABLED !== "1") {
    return (
      <>
        <PageHeader title="QR verification" />
        <Alert tone="warning" title="Pickup verification unavailable">
          The pickup service has not been enabled for this environment.
        </Alert>
      </>
    );
  }
  const roundId = (await searchParams)?.round_id;
  return (
    <PickupVerification
      userId={userId}
      initialRoundId={typeof roundId === "string" ? roundId : undefined}
    />
  );
}
