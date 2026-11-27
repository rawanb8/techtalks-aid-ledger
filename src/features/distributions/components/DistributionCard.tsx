import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { formatDistributionDate } from "../content";
import type { DistributionRoundPreview } from "../types";
import { DistributionStatus } from "./DistributionStatus";

interface DistributionCardProps {
  round: DistributionRoundPreview;
  onView: () => void;
}

export function DistributionCard({ round, onView }: DistributionCardProps) {
  return (
    <Card className="flex h-full flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-display text-xl font-semibold text-ink">{round.name}</h3>
          <p className="mt-2 text-sm text-ink-muted">
            <time dateTime={round.distribution_date}>
              {formatDistributionDate(round.distribution_date)}
            </time>
          </p>
        </div>
        <DistributionStatus status={round.status} />
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-sm text-ink-muted">{round.assigned} households assigned</p>
        <Button
          variant="secondary"
          onClick={onView}
          data-round-id={round.id}
          aria-label={`View details for ${round.name}`}
        >
          View details
        </Button>
      </div>
    </Card>
  );
}
