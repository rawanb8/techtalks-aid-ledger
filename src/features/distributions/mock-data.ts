import type { DistributionRoundPreview } from "./types";
import { MOCK_ROUND_ASSIGNMENTS } from "./mock-beneficiaries";

// Synthetic demonstration fixtures. Never submit these IDs or records to a backend.
export const MOCK_DISTRIBUTIONS: readonly DistributionRoundPreview[] = [
  {
    id: "demo-round-1",
    name: "Winter Food Distribution",
    distribution_date: "2026-12-10",
    status: "planned",
    assigned: 24,
    assignedBeneficiaryIds: MOCK_ROUND_ASSIGNMENTS["demo-round-1"],
    completed: 0,
  },
  {
    id: "demo-round-2",
    name: "Emergency Family Assistance",
    distribution_date: "2026-11-27",
    status: "active",
    assigned: 40,
    assignedBeneficiaryIds: MOCK_ROUND_ASSIGNMENTS["demo-round-2"],
    completed: 26,
  },
  {
    id: "demo-round-3",
    name: "November Relief Distribution",
    distribution_date: "2026-11-20",
    status: "completed",
    assigned: 32,
    assignedBeneficiaryIds: MOCK_ROUND_ASSIGNMENTS["demo-round-3"],
    completed: 32,
  },
  {
    id: "demo-round-4",
    name: "Community Aid Round",
    distribution_date: "2026-11-15",
    status: "cancelled",
    assigned: 0,
    assignedBeneficiaryIds: MOCK_ROUND_ASSIGNMENTS["demo-round-4"],
    completed: 0,
  },
];
