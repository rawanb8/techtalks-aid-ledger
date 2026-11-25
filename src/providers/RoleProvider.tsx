"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { UserRole } from "../types/auth";

/**
 * Makes the signed-in staff role available to client components.
 * This only adapts the interface (which links show). Real permissions are
 * enforced by server route guards, Supabase RLS and Edge Functions (TDD 6.3).
 * The authenticated layout passes the verified profile role into AppShell.
 */
const RoleContext = createContext<UserRole | undefined>(undefined);

export function RoleProvider({ role, children }: { role: UserRole; children: ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

export function useRole(): UserRole {
  const role = useContext(RoleContext);
  if (!role) throw new Error("useRole must be used within a verified RoleProvider.");
  return role;
}
