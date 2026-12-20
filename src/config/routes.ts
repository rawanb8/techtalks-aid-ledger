/**
 * Every app URL in one place. Import from here instead of typing paths.
 * Names follow the team prototype. /beneficiaries/register is Aya's page (S1-04),
 * /login is Rawan's (S1-01).
 */
export const ROUTES = {
  home: "/",
  login: "/login",
  authCallback: "/auth/callback",
  dashboard: "/dashboard",
  beneficiaries: "/beneficiaries",
  registerHousehold: "/beneficiaries/register",
  duplicates: "/duplicates",
  distributions: "/distributions",
  newDistribution: "/distributions/new",
  verify: "/verify",
  reports: "/reports",
} as const;

export type AppRoute = (typeof ROUTES)[keyof typeof ROUTES];

export const distributionHref = (id: string) => `${ROUTES.distributions}/${encodeURIComponent(id)}`;
export const assignmentHref = (id: string) => `${distributionHref(id)}/assign`;
export const historicalPickupHref = (id: string) => `${distributionHref(id)}/pickup-status`;
export const reportHref = (id: string) => `${ROUTES.reports}?round_id=${encodeURIComponent(id)}`;
export const distributionStepHref = (step: "details" | "households" | "review") =>
  step === "details" ? ROUTES.newDistribution : `${ROUTES.newDistribution}?step=${step}`;
