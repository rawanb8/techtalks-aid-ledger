import { Badge } from "../../../components/ui/Badge";
import { DISTRIBUTION_STATUS_CONFIG } from "../content";
import type { DistributionStatus as Status } from "../types";

export function DistributionStatus({ status }: { status: Status }) {
  const { label, tone } = DISTRIBUTION_STATUS_CONFIG[status];
  return <Badge tone={tone}>{label}</Badge>;
}
