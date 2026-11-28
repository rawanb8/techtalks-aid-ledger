import type { DemoBeneficiary } from "./types";

// Deterministic, wholly fictitious fixtures. Never submit these records to a backend.
const areas = [
  "Lantern Quarter",
  "Meadow District",
  "Cloud Valley",
  "Pebble Grove",
  "Comet Heights",
  "Willow Park",
];
const names = [
  "Amber",
  "Birch",
  "Cedar",
  "Dawn",
  "Elm",
  "Fern",
  "Garnet",
  "Hazel",
  "Iris",
  "Juniper",
  "Kestrel",
  "Linden",
  "Maple",
  "Nova",
  "Olive",
  "Pine",
  "Quartz",
  "Rowan",
  "Sage",
  "Willow",
];
const firstNames = ["Lantern", "Meadow", "Comet", "Cloud", "Pebble"];

export const MOCK_BENEFICIARIES: readonly DemoBeneficiary[] = Array.from(
  { length: 500 },
  (_, index) => ({
    id: `HH-${String(index + 1).padStart(4, "0")}`,
    family_name:
      index < 5
        ? `${firstNames[index]} household`
        : `${names[index % names.length]} ${String(Math.floor(index / names.length) + 1).padStart(2, "0")} household`,
    area: areas[index % areas.length],
    status:
      index === 3 || (index > 4 && index % 11 === 0)
        ? "inactive"
        : index === 4 || (index > 4 && index % 17 === 0)
          ? "duplicate"
          : "active",
    pendingDuplicateReview: index === 2 || (index > 4 && index % 9 === 0),
    created_at: new Date(Date.UTC(2025, 0, 1 + index)).toISOString(),
  }),
);

// Existing mock assignments match the original aggregate counts. First five stay unassigned.
const assignableIds = MOCK_BENEFICIARIES.slice(5)
  .filter((record) => record.status === "active")
  .map((record) => record.id);
export const MOCK_ROUND_ASSIGNMENTS: Readonly<Record<string, readonly string[]>> = {
  "demo-round-1": assignableIds.slice(0, 24),
  "demo-round-2": assignableIds.slice(10, 50),
  "demo-round-3": assignableIds.slice(30, 62),
  "demo-round-4": [],
};
