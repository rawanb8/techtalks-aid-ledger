"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { UserRole } from "../types/auth";

/**
 * Makes the signed-in staff role available to client components.
 * This only adapts the interface (which links show). Real permissions are
 * enforced server-side by Supabase RLS and Edge Functions (TDD 6.3).
 * Authentication (S1-01) should pass the session role into AppShell.
 */
const RoleContext = createContext<UserRole>("coordinator");

export function RoleProvider({ role, children }: { role: UserRole; children: ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

export function useRole(): UserRole {
  return useContext(RoleContext);
}
