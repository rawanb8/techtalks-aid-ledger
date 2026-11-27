import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { PageHeader } from "../../../components/ui/PageHeader";
import { formatDistributionDate } from "../content";
import type { DistributionRoundPreview } from "../types";
import { DistributionStatus } from "./DistributionStatus";

interface DistributionDetailsProps {
  round: DistributionRoundPreview;
  onBack: () => void;
}

export function DistributionDetails({ round, onBack }: DistributionDetailsProps) {
  const pending = round.assigned - round.completed;
  const progress = round.assigned > 0 ? (round.completed / round.assigned) * 100 : 0;
  const stats = [
    { label: "Assigned households", value: round.assigned },
    { label: "Completed pickups", value: round.completed },
    { label: "Pending pickups", value: pending },
  ];

  return (
    <>
      <Button variant="ghost" className="mb-5" onClick={onBack}>
        Back to distributions
      </Button>
      <PageHeader
        kicker="Distribution details"
        title={round.name}
        description="Preview the synthetic assignments and pickup progress for this round."
        meta={
          <>
            Distribution date:{" "}
            <time dateTime={round.distribution_date}>
              {formatDistributionDate(round.distribution_date)}
            </time>
          </>
        }
        actions={<DistributionStatus status={round.status} />}
        className="[&>div]:min-w-0 [&_h1]:break-words"
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <dl>
              <dt className="text-sm text-ink-muted">{stat.label}</dt>
              <dd className="mt-2 font-display text-3xl font-semibold text-primary">
                {stat.value}
              </dd>
            </dl>
          </Card>
        ))}
      </div>
      <Card className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-ink">Distribution progress</h2>
          <p className="text-sm font-semibold text-primary">{Math.round(progress)}% complete</p>
        </div>
        <progress
          className="mt-4 h-3 w-full overflow-hidden rounded-full bg-surface-muted accent-primary [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-surface-muted [&::-webkit-progress-value]:bg-primary"
          max={100}
          value={progress}
          aria-label="Distribution completion progress"
        />
        <p className="mt-3 text-sm text-ink-muted">
          {round.completed} of {round.assigned} households collected aid.
          {round.assigned === 0 && " No households are assigned to this round."}
        </p>
      </Card>
    </>
  );
}
