import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireAuthenticatedUser } from "../../lib/supabase/server";
import { LogoutButton } from "./logout-button";

type ProtectedPageProps = { children: ReactNode };

export function ProtectedPage({ children }: ProtectedPageProps) {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6">
          Checking session…
        </p>
      }
    >
      <AuthenticatedWorkspace>{children}</AuthenticatedWorkspace>
    </Suspense>
  );
}

async function AuthenticatedWorkspace({ children }: ProtectedPageProps) {
  await requireAuthenticatedUser();

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b px-6 py-4">
        <nav aria-label="Workspace" className="flex flex-wrap gap-4">
          <Link href="/dashboard" prefetch={false} className="underline">
            Dashboard
          </Link>
          <Link href="/beneficiaries/new" prefetch={false} className="underline">
            New beneficiary
          </Link>
        </nav>
        <LogoutButton />
      </header>
      <main className="p-6">{children}</main>
    </>
  );
}
