/** Staff roles from TDD section 6.1. Guests only see the login page. */
export type UserRole = "coordinator" | "volunteer";

export const ROLE_LABELS: Record<UserRole, string> = {
  coordinator: "Coordinator",
  volunteer: "Volunteer",
};

/** What the interface needs to show about the signed-in staff member. */
export interface SessionUser {
  name: string;
  email?: string;
}
