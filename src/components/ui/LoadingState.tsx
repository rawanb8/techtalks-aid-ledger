import { cn } from "../../lib/cn";
import styles from "./LoadingState.module.css";

interface LoadingStateProps {
  layout?: "page" | "content" | "inline";
  className?: string;
}

export function LoadingSpinner({
  small = false,
  className,
}: {
  small?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn(styles.spinner, small && styles.small, className)} />
  );
}

export function LoadingState({ layout = "inline", className }: LoadingStateProps) {
  return (
    <div className={cn(styles.state, styles[layout], className)} role="status" aria-atomic="true">
      <div className={styles.message}>
        <LoadingSpinner />
        <div>
          <p className={styles.title}>Loading...</p>
          <p className={styles.subtitle}>Just a moment, please.</p>
        </div>
      </div>
    </div>
  );
}
