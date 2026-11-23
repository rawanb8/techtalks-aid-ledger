import type { ReactNode } from "react";

import { AppShell } from "@/src/components/layout/AppShell";
import { LogoutButton } from "@/src/features/auth/logout-button";

/**
 * Shared layout for signed-in staff pages: sidebar, top bar, content.
 * Pages outside this route group (e.g. /login) get no shell.
 * The bracketed folder name does not appear in the URL.
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <AppShell sessionActions={<LogoutButton />}>{children}</AppShell>;
}
