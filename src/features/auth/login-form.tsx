"use client";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { FormField, fieldDescribedBy } from "../../components/ui/form/FormField";
import { Input } from "../../components/ui/form/Input";
import { LoadingState } from "../../components/ui/LoadingState";
import { ROUTES } from "../../config/routes";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { GoogleIcon, LoginIcon } from "./login-icon";
import styles from "./login.module.css";

const credentialsError = "Unable to sign in with that email and password.";
const unavailableError = "Unable to reach sign-in right now. Please try again.";
const googleError = "Unable to start Google sign-in. Please try again.";

type SignInMethod = "password" | "google";

export function LoginForm({ initialError = "" }: { initialError?: string }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [pendingMethod, setPendingMethod] = useState<SignInMethod | null>(null);
  const [fieldErrors, setFieldErrors] = useState({ email: "", password: "" });
  const [signInError, setSignInError] = useState(initialError);
  const submissionPending = useRef<SignInMethod | null>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const isSubmitting = pendingMethod !== null;

  useEffect(() => {
    function restoreAfterGoogleNavigation(event: PageTransitionEvent) {
      if (event.persisted && submissionPending.current === "google") {
        submissionPending.current = null;
        setPendingMethod(null);
      }
    }

    window.addEventListener("pageshow", restoreAfterGoogleNavigation);
    return () => window.removeEventListener("pageshow", restoreAfterGoogleNavigation);
  }, []);

  useEffect(() => {
    if (isSubmitting) return;
    restoreFocus.current?.focus();
    restoreFocus.current = null;
  }, [isSubmitting]);

  function beginSignIn(method: SignInMethod) {
    const focused = document.activeElement;
    restoreFocus.current =
      focused instanceof HTMLElement && focused !== document.body ? focused : null;
    submissionPending.current = method;
    setPendingMethod(method);
  }

  async function handleGoogleSignIn() {
    if (submissionPending.current) return;

    beginSignIn("google");
    setSignInError("");
    setFieldErrors({ email: "", password: "" });

    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: new URL(ROUTES.authCallback, window.location.origin).href },
      });
      if (!error && data.url) return;
    } catch {
      // Present the same retry message for SDK and network errors.
    }

    setSignInError(googleError);
    submissionPending.current = null;
    setPendingMethod(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionPending.current) return;

    const emailField = event.currentTarget.elements.namedItem("email");
    const passwordField = event.currentTarget.elements.namedItem("password");
    if (!(emailField instanceof HTMLInputElement) || !(passwordField instanceof HTMLInputElement)) {
      return;
    }

    const email = emailField.value.trim();
    const password = passwordField.value;
    const errors = {
      email: !email
        ? "Enter your work email."
        : emailField.validity.typeMismatch
          ? "Enter a valid email address."
          : "",
      password: password ? "" : "Enter your password.",
    };

    setSignInError("");
    setFieldErrors(errors);
    if (errors.email || errors.password) return;

    beginSignIn("password");

    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (!error) {
        router.replace(ROUTES.dashboard);
        return;
      }

      setSignInError(
        isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500
          ? unavailableError
          : credentialsError,
      );
    } catch {
      setSignInError(unavailableError);
    }

    submissionPending.current = null;
    setPendingMethod(null);
  }

  return (
    <>
      <p id="login-role-note" className={styles.roleNote}>
        Workspace access is managed by your organization.
      </p>

      <form
        className={styles.form}
        method="post"
        noValidate
        inert={isSubmitting}
        onSubmit={handleSubmit}
      >
        <FormField id="login-email" label="Work email" required error={fieldErrors.email}>
          <Input
            className="text-base"
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@organization.org"
            required
            readOnly={isSubmitting}
            invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldDescribedBy("login-email", { error: fieldErrors.email })}
            onChange={() => {
              if (fieldErrors.email) setFieldErrors({ ...fieldErrors, email: "" });
              if (signInError) setSignInError("");
            }}
          />
        </FormField>
        <FormField id="login-password" label="Password" required error={fieldErrors.password}>
          <div className={styles.passwordField}>
            <Input
              className="text-base"
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              readOnly={isSubmitting}
              invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldDescribedBy("login-password", { error: fieldErrors.password })}
              onChange={() => {
                if (fieldErrors.password) setFieldErrors({ ...fieldErrors, password: "" });
                if (signInError) setSignInError("");
              }}
            />
            <button
              className={styles.visibility}
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-controls="login-password"
              onClick={() => setShowPassword(!showPassword)}
            >
              <LoginIcon name={showPassword ? "eyeOff" : "eye"} />
            </button>
          </div>
        </FormField>

        {signInError && <Alert tone="danger">{signInError}</Alert>}
        <Button
          className={styles.submit}
          type="submit"
          variant="accent"
          size="lg"
          disabled={isSubmitting}
        >
          {pendingMethod === "password" ? "Signing in…" : "Enter workspace"}
          {pendingMethod !== "password" && <LoginIcon name="arrow" />}
        </Button>
        <span className={styles.divider}>or</span>
        <Button
          className={styles.googleButton}
          type="button"
          variant="secondary"
          size="lg"
          disabled={isSubmitting}
          onClick={handleGoogleSignIn}
        >
          <GoogleIcon />
          {pendingMethod === "google" ? "Connecting to Google…" : "Continue with Google"}
        </Button>
      </form>
      {isSubmitting && <LoadingState layout="page" className={styles.pendingOverlay} />}
    </>
  );
}
