import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/src/components/ui/LoadingState";
import { LoginForm } from "@/src/features/auth/login-form";
import { LoginIcon } from "@/src/features/auth/login-icon";
import styles from "@/src/features/auth/login.module.css";

export const metadata: Metadata = {
  title: "Sign in to AidLedger",
  description: "Sign in to your AidLedger workspace.",
};

type LoginSearchParams = Promise<{ google?: string | string[] }>;

async function LoginFeedbackForm({ searchParams }: { searchParams: LoginSearchParams }) {
  const { google } = await searchParams;
  let signInMessage = "";
  if (google === "cancelled") signInMessage = "Google sign-in was cancelled or declined.";
  if (google === "failed") signInMessage = "Unable to sign in with Google. Please try again.";
  if (google === "denied") signInMessage = "This account does not have access to AidLedger.";
  return <LoginForm initialError={signInMessage} />;
}

export default function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  return (
    <main className={styles.page}>
      <div className={styles.brandPanel}>
        <div className={`${styles.brand} font-display`}>
          <span className={styles.brandIcon}>
            <LoginIcon name="heart" />
          </span>
          <span>
            Aid<span>Ledger</span>
          </span>
        </div>

        <div className={styles.watermark} aria-hidden="true">
          <LoginIcon name="heart" />
        </div>

        <div className={styles.story}>
          <p className={styles.storyLabel}>
            <LoginIcon name="sparkles" />
            Built for accountable aid
          </p>
          <p className={`${styles.headline} font-display`}>
            Every family supported.
            <br />
            <span>Every parcel</span> tracked.
          </p>
          <p className={styles.description}>
            A clear, secure workspace for humanitarian teams delivering support where it matters
            most.
          </p>
        </div>

        <div className={styles.impact}>
          <div className={styles.avatars} aria-hidden="true">
            <span>RD</span>
            <span>HM</span>
            <span>NK</span>
          </div>
          <p>
            <strong>2,418 families</strong>
            <span>Example impact metric</span>
          </p>
        </div>
      </div>

      <section className={styles.signInPanel} aria-labelledby="login-heading">
        <div className={styles.content}>
          <header className={styles.intro}>
            <p className={styles.eyebrow}>Welcome back</p>
            <h1 id="login-heading" className="font-display">
              Sign in to AidLedger
            </h1>
            <p className={styles.subtitle}>Use your staff account to access your workspace.</p>
          </header>

          <Suspense fallback={<LoadingState className={styles.formLoading} />}>
            <LoginFeedbackForm searchParams={searchParams} />
          </Suspense>

          <p className={styles.security}>
            <LoginIcon name="shield" />
            Protected workspace
          </p>
        </div>
      </section>
    </main>
  );
}
