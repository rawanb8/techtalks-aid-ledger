"use client";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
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
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const submissionPending = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionPending.current) return;

    const emailField = emailInput.current;
    const passwordField = passwordInput.current;
    if (!emailField || !passwordField) return;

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
        router.replace("/dashboard");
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
        <legend className={styles.visuallyHidden}>Workspace role</legend>
        {roles.map(({ name, description, icon }, index) => (
          <label className={styles.role} key={name}>
            <input
              className={styles.visuallyHidden}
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
        <div className={styles.field}>
          <label htmlFor="login-email">Work email</label>
          <input
            ref={emailInput}
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@organization.org"
            required
            readOnly={isSubmitting}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
            onChange={() => {
              if (fieldErrors.email) setFieldErrors({ ...fieldErrors, email: "" });
              if (signInError) setSignInError("");
            }}
          />
          {fieldErrors.email && (
            <p className={styles.error} id="login-email-error" role="alert">
              {fieldErrors.email}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label htmlFor="login-password">Password</label>
          <div className={styles.passwordField}>
            <input
              ref={passwordInput}
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              readOnly={isSubmitting}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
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
          {fieldErrors.password && (
            <p className={styles.error} id="login-password-error" role="alert">
              {fieldErrors.password}
            </p>
          )}
        </div>

        {signInError && (
          <p className={styles.signInError} role="alert">
            {signInError}
          </p>
        )}
        <button className={styles.submit} type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Signing in…" : "Enter workspace"}
          {isSubmitting ? <span className={styles.spinner} /> : <LoginIcon name="arrow" />}
        </button>
        <span className={styles.visuallyHidden} role="status">
          {isSubmitting && "Signing in…"}
        </span>
      </form>
    </>
  );
}
