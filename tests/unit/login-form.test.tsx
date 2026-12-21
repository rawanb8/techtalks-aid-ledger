import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import LoginPage from "../../app/login/page";
import { LoginForm } from "../../src/features/auth/login-form";
import { LogoutButton } from "../../src/features/auth/logout-button";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  signInWithOAuth: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({ auth: mocks }),
}));
beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mockLocationReplace() {
  const replace = vi.fn();
  // jsdom's Location methods are non-configurable, so substitute the window
  // for these tests while forwarding all other properties to the real window.
  vi.stubGlobal(
    "window",
    new Proxy(window, {
      get(target, property) {
        return property === "location" ? { replace } : Reflect.get(target, property, target);
      },
    }),
  );
  return replace;
}

async function renderCallbackMessage(google: string) {
  const html = await renderToReadableStream(
    <LoginPage searchParams={Promise.resolve({ google })} />,
  );
  await html.allReady;
  const document = new DOMParser().parseFromString(await new Response(html).text(), "text/html");
  return document.querySelector('[role="alert"]')?.textContent;
}

it("signs in with credentials without offering a permission selector", async () => {
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  render(<LoginForm />);
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByText("Workspace access is managed by your organization.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/work email/i), {
    target: { value: "layla@example.org" },
  });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Enter workspace" }));
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
  expect(mocks.signInWithPassword).toHaveBeenCalledWith({
    email: "layla@example.org",
    password: "test-password",
  });
});

it("starts Google OAuth with the app callback and prevents overlapping sign-ins", async () => {
  mocks.signInWithOAuth.mockResolvedValue({
    data: { url: "https://auth.example.org" },
    error: null,
  });
  render(<LoginForm />);
  fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

  const pendingButton = screen.getByRole("button", { name: "Connecting to Google…" });
  expect(pendingButton).toBeDisabled();
  expect(pendingButton.closest("form")).toHaveAttribute("inert");
  expect(screen.getByRole("status")).toHaveTextContent("Just a moment, please.");
  expect(screen.getByText("Loading...", { exact: true })).toBeVisible();
  expect(screen.getByRole("button", { name: "Enter workspace" })).toBeDisabled();
  fireEvent.click(pendingButton);
  await waitFor(() => expect(mocks.signInWithOAuth).toHaveBeenCalledTimes(1));
  expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/auth/callback` },
  });
  expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  expect(mocks.replace).not.toHaveBeenCalled();
});

it("shows a generic error and enables retry when Google sign-in fails to start", async () => {
  mocks.signInWithOAuth.mockRejectedValue(new Error("provider details"));
  render(<LoginForm />);
  const button = screen.getByRole("button", { name: "Continue with Google" });
  button.focus();
  fireEvent.click(button);

  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to start Google sign-in");
  expect(screen.queryByText(/provider details/)).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(button).toBeEnabled();
  expect(button).toHaveFocus();
  expect(screen.getByRole("button", { name: "Enter workspace" })).toBeEnabled();
});

it.each([
  ["cancelled", "Google sign-in was cancelled or declined."],
  ["failed", "Unable to sign in with Google. Please try again."],
  ["denied", "This account does not have access to AidLedger."],
])("shows a fixed message for a %s callback", async (google, message) => {
  expect(await renderCallbackMessage(google)).toBe(message);
});

it("ignores arbitrary callback messages", async () => {
  expect(await renderCallbackMessage("provider details")).toBeUndefined();
});

it("allows sign-in again after returning from Google with the browser Back button", () => {
  mocks.signInWithOAuth.mockReturnValue(new Promise(() => {}));
  render(<LoginForm />);
  fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
  expect(screen.getByRole("button", { name: "Connecting to Google…" })).toBeDisabled();

  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));

  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Enter workspace" })).toBeEnabled();
  expect(screen.queryByRole("status")).toBeNull();
});

it("signs out with the existing scope and redirects to the login page", async () => {
  const replace = mockLocationReplace();
  mocks.signOut.mockResolvedValue({ error: null });
  const marker = "aidledger:distribution-create:pending:synthetic";
  sessionStorage.setItem(marker, "pending");
  render(<LogoutButton />);
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));

  await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith("/login"));
  expect(mocks.signOut).toHaveBeenCalledWith();
  expect(sessionStorage.getItem(marker)).toBeNull();
});

it("shows a logout failure without navigating away and allows a successful retry", async () => {
  const replace = mockLocationReplace();
  mocks.signOut
    .mockResolvedValueOnce({ error: new Error("private Auth details") })
    .mockResolvedValueOnce({ error: null });
  render(<LogoutButton />);
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Unable to log out. Please try again.",
  );
  expect(screen.queryByText(/private Auth details/)).toBeNull();
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();

  const retry = screen.getByRole("button", { name: "Log out" });
  expect(retry).toBeEnabled();
  fireEvent.click(retry);
  await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith("/login"));
  expect(mocks.signOut).toHaveBeenCalledTimes(2);
});
