import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { ROUTES, type AppRoute } from "../../config/routes";
import type { SessionUser, UserRole } from "../../types/auth";
import { getActiveNavItem } from "../navigation";
import { createSupabaseServerClient } from "../supabase/server";

interface StaffSession {
  role: UserRole;
  user: SessionUser;
}

// React cache deduplicates only within a server render, never across requests.
const getStaffSession = cache(async (): Promise<StaffSession | null> => {
  const cookieStore = await cookies();
  try {
    const supabase = createSupabaseServerClient({
      getAll: () => cookieStore.getAll(),
      // Proxy refreshes cookies; Server Components cannot write them.
      setAll() {},
    });
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return null;

    const { data: profile, error: profileError } = await supabase
      .from("users")
      .select("id, full_name, role")
      .eq("id", auth.user.id)
      .single();

    if (
      profileError ||
      !profile ||
      profile.id !== auth.user.id ||
      (profile.role !== "coordinator" && profile.role !== "volunteer") ||
      typeof profile.full_name !== "string" ||
      !profile.full_name.trim()
    ) {
      return null;
    }

    return {
      role: profile.role,
      user: { name: profile.full_name, email: auth.user.email },
    };
  } catch {
    return null;
  }
});

export async function requireStaff(): Promise<StaffSession> {
  const session = await getStaffSession();
  // Login is public and does not automatically redirect an existing session.
  if (!session) redirect(ROUTES.login);
  return session;
}

/** Check at each page entry point before rendering any protected content. */
export async function requireRouteAccess(route: AppRoute): Promise<StaffSession> {
  const session = await requireStaff();
  // Sub-pages inherit the existing module's TDD permissions, including registration.
  const item = getActiveNavItem(route);
  if (!item?.roles.includes(session.role)) redirect(ROUTES.dashboard);
  return session;
}
