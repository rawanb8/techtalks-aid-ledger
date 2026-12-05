import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";

export function DistributionReadFailure({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="space-y-3">
      <Alert tone="danger">{message}</Alert>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
