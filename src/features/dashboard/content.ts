import type { IconName } from "../../components/icons";
import { SITE } from "../../config/site";
import type { UserRole } from "../../types/auth";

/** Photos in public/images. Replace a file to change a photo everywhere it is used. */
export const DASHBOARD_IMAGES = {
  hero: {
    src: "/images/aid-handover.webp",
    alt: "A volunteer hands a food parcel to a smiling woman at an outdoor distribution point.",
  },
  pickup: {
    src: "/images/family-pickup.webp",
    alt: "A father and daughter walk home from a distribution centre carrying a parcel and a tote bag.",
  },
  packing: {
    src: "/images/packing-parcel.webp",
    alt: "Hands pack lentils, rice, oil, and canned food into a tote bag.",
  },
} as const;

/** Dashboard hero. The headline is the team prototype's tagline (rule BR-02). */
export const WELCOME = {
  kicker: `Welcome to ${SITE.name}`,
  headlineStart: "Every household counted",
  highlight: "once",
  secondLine: SITE.taglineSecond,
  sticker: {
    title: "One pickup per round",
    text: "A second scan of the same QR code is rejected.",
  },
} as const;

/** Intro for the module cards. */
export const MODULES_INTRO = {
  kicker: "What you can do",
  title: "One workflow, from registration to report",
  description:
    "Registration, duplicate reviews, distribution rounds, QR verification, and reporting work together, so every household is counted once and every pickup is recorded.",
} as const;

export interface JourneyStep {
  title: string;
  description: string;
  /** Who performs the step. "system" means AidLedger does it automatically. */
  actors: readonly (UserRole | "system")[];
}

/** The main MVP journey, from PRD section 3 (Core User Journey). */
export const JOURNEY_STEPS: readonly JourneyStep[] = [
  {
    title: "Register the household",
    description: "Enter the family name, area, and optional phone number.",
    actors: ["volunteer"],
  },
  {
    title: "Check for duplicates",
    description: "Possible matches are flagged for a coordinator to confirm or dismiss.",
    actors: ["system", "coordinator"],
  },
  {
    title: "Plan the round",
    description: "Create a distribution round and assign eligible households.",
    actors: ["coordinator"],
  },
  {
    title: "Verify each pickup",
    description: "Scan the household's QR code. Repeated pickups are rejected.",
    actors: ["volunteer"],
  },
  {
    title: "Review the report",
    description: "See assigned, completed, and pending pickups for the round.",
    actors: ["coordinator"],
  },
];

export const ACTOR_LABELS: Record<JourneyStep["actors"][number], string> = {
  volunteer: "Volunteer",
  coordinator: "Coordinator",
  system: "Automatic",
};

/** "How it works" block, from PRD sections 2.3 and 3. */
export const HOW_IT_WORKS = {
  kicker: "How it works",
  title: "From registration to the final report",
  description:
    "Volunteers register families and verify pickups. Coordinators review possible duplicates, plan rounds, and follow each round's report.",
  stat: { value: "100%", label: "of repeated pickups rejected", source: "PRD success target" },
  note: "One household, one pickup, every round.",
} as const;

/** Stored-record shortcuts in the prototype's two-panel layout. */
export const ACTIVITY_PANELS = [
  {
    id: "registrations",
    title: "Registered households",
    descriptionTitle: "Find a household",
    description: "Search the beneficiary directory for household details and current status.",
    icon: "households",
  },
  {
    id: "activity",
    title: "Distribution activity",
    descriptionTitle: "Follow each pickup",
    description: "Open the distribution workflow available to your staff role.",
    icon: "checklist",
  },
] as const satisfies readonly {
  id: string;
  title: string;
  descriptionTitle: string;
  description: string;
  icon: IconName;
}[];
