import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LoginForm } from "../../src/features/auth/login-form";

const mocks = vi.hoisted(() => ({ replace: vi.fn(), signInWithPassword: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({ auth: { signInWithPassword: mocks.signInWithPassword } }),
}));
afterEach(cleanup);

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
