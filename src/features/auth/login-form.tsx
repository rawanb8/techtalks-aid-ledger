"use client";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { FormField, fieldDescribedBy } from "../../components/ui/form/FormField";
import { Input } from "../../components/ui/form/Input";
import { ROUTES } from "../../config/routes";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { LoginIcon } from "./login-icon";
import styles from "./login.module.css";

const roles = [
  { name: "Coordinator", description: "Coordination workspace", icon: "shield" },
  { name: "Volunteer", description: "Field workspace", icon: "volunteer" },
] as const;

const credentialsError = "Unable to sign in with that email and password.";
const unavailableError = "Unable to reach sign-in right now. Please try again.";

export function LoginForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({ email: "", password: "" });
  const [signInError, setSignInError] = useState("");
  const submissionPending = useRef(false);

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

    submissionPending.current = true;
    setIsSubmitting(true);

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

    submissionPending.current = false;
    setIsSubmitting(false);
  }

  return (
    <>
      <fieldset className={styles.roles} aria-describedby="login-role-note">
        <legend className="sr-only">Workspace role</legend>
        {roles.map(({ name, description, icon }, index) => (
          <label className={styles.role} key={name}>
            <input
              className="sr-only"
              name="workspace-role"
              type="radio"
              value={name}
              defaultChecked={index === 0}
            />
            <span className={styles.roleCard}>
              <LoginIcon name={icon} />
              <span className={styles.roleText}>
                <strong>{name}</strong>
                <span>{description}</span>
              </span>
              <span className={styles.roleCheck}>
                <LoginIcon name="check" />
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <p id="login-role-note" className={styles.roleNote}>
        Workspace access is managed by your organization.
      </p>

      <form className={styles.form} method="post" noValidate onSubmit={handleSubmit}>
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
          {isSubmitting ? "Signing in…" : "Enter workspace"}
          {isSubmitting ? (
            <span className={styles.spinner} aria-hidden="true" />
          ) : (
            <LoginIcon name="arrow" />
          )}
        </Button>
        <span className="sr-only" role="status">
          {isSubmitting && "Signing in…"}
        </span>
      </form>
    </>
  );
}
