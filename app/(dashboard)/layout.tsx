import type { ReactNode } from "react";

import { AppShell } from "@/src/components/layout/AppShell";
import { LogoutButton } from "@/src/features/auth/logout-button";
import { requireStaff } from "@/src/lib/auth/server";
import { DistributionSessionProvider } from "@/src/features/distributions/distribution-session";
import { DistributionCreationProvider } from "@/src/features/distributions/distribution-creation-session";

/**
 * Shared layout for signed-in staff pages: sidebar, top bar, content.
 * Pages outside this route group (e.g. /login) get no shell.
 * The bracketed folder name does not appear in the URL.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { role, user, userId } = await requireStaff();
  return (
    <AppShell role={role} user={user} sessionActions={<LogoutButton />}>
      {role === "coordinator" ? (
<<<<<<< HEAD
        <DistributionSessionProvider key={user.email ?? user.name} live>
          {children}
=======
        <DistributionSessionProvider key={user.email ?? user.name}>
          <DistributionCreationProvider key={userId} coordinatorId={userId}>
            {children}
          </DistributionCreationProvider>
>>>>>>> origin/main
        </DistributionSessionProvider>
      ) : (
        children
      )}
    </AppShell>
  );
}
