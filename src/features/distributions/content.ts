import type { BadgeTone } from "../../components/ui/Badge";
import type { DistributionStatus } from "./types";

export const ASSIGNMENT_READ_ONLY_NOTICE =
  "Completed and cancelled rounds are read-only. Households cannot be assigned to these rounds.";

export const DISTRIBUTION_STATUS_CONFIG: Record<
  DistributionStatus,
  { label: string; tone: BadgeTone }
> = {
  planned: { label: "Planned", tone: "warning" },
  active: { label: "Active", tone: "success" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeZone: "UTC",
});

export function formatDistributionDate(date: string): string {
  return dateFormatter.format(new Date(date));
}
