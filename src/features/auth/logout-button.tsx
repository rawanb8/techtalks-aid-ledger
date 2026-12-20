"use client";

import { useRef, useState } from "react";
import { LoadingSpinner } from "../../components/ui/LoadingState";
import { ROUTES } from "../../config/routes";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";

export function LogoutButton() {
  const submissionPending = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  async function handleLogout() {
    if (submissionPending.current) return;

    submissionPending.current = true;
    setIsSubmitting(true);
    setSignOutError("");

    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch {
      setSignOutError("Unable to log out. Please try again.");
      submissionPending.current = false;
      setIsSubmitting(false);
      return;
    }

    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith("aidledger:distribution-create:pending:"))
          sessionStorage.removeItem(key);
      }
    } catch {
      // Sign-out still succeeds when the browser blocks storage access.
    }
    // Discard preserved route/layout state before another staff member signs in.
    // A client navigation can restore the old menu's pending logout state.
    window.location.replace(ROUTES.login);
  }

  return (
    <div>
      <button
        className="rounded-md border px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
        type="button"
        disabled={isSubmitting}
        onClick={handleLogout}
      >
        {isSubmitting && <LoadingSpinner small className="me-2" />}
        {isSubmitting ? "Logging out…" : "Log out"}
      </button>
      <span className="sr-only" role="status">
        {isSubmitting && "Logging out…"}
      </span>
      {signOutError && <p role="alert">{signOutError}</p>}
    </div>
  );
}
