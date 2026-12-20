import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { webcrypto } from "node:crypto";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BeneficiaryRegistrationForm } from "../../../src/features/beneficiaries/BeneficiaryRegistrationForm";
import type { BeneficiaryRegistrationData } from "../../../src/types/beneficiary-registration";
import { ROUTES } from "../../../src/config/routes";

const { invoke, toDataURL } = vi.hoisted(() => ({
  invoke: vi.fn(),
  toDataURL: vi.fn(async () => "data:image/png;base64,fixture"),
}));

vi.mock("qrcode", () => ({ toDataURL }));

vi.mock("../../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({
    functions: { invoke },
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: actor }, access_token: "synthetic-session" } },
        error: null,
      }),
      onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
        queueMicrotask(() => callback("INITIAL_SESSION", { user: { id: actor } }));
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
  }),
}));

const actor = "11111111-1111-4111-8111-111111111111";
async function renderForm() {
  render(<BeneficiaryRegistrationForm userId={actor} />);
  await screen.findByRole("textbox", { name: "Family name" });
}
const saved: BeneficiaryRegistrationData = {
  id: "d3cf6deb-a027-4017-a28c-85e63faf9ff4",
  family_name: "El Haddad",
  status: "active",
  qr_token: "11a0de74-fcfd-43bd-99b7-b8a56cb6f7b6",
  possible_duplicates: [],
};

function savedResponse(data: unknown = saved, status = 201) {
  return { data: { success: true, data }, error: null, response: new Response(null, { status }) };
}

function goToConfirmation() {
  fireEvent.change(screen.getByRole("textbox", { name: "Family name" }), {
    target: { value: "Haddad" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Saida" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number (optional)" }), {
    target: { value: "03 123 456" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "Data consent received" }));
  fireEvent.click(screen.getByRole("button", { name: "Preview duplicate check" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to confirmation" }));
  return screen.getByRole("button", { name: "Register household" });
}

describe("beneficiary registration form", () => {
  beforeEach(() => {
    invoke.mockReset();
    localStorage.clear();
    vi.stubGlobal("crypto", webcrypto);
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request: async (_name: string, run: () => unknown) => run() },
    });
  });

  it("blocks submission with native validation", async () => {
    await renderForm();
    const familyName = screen.getByRole<HTMLInputElement>("textbox", { name: "Family name" });
    const area = screen.getByRole<HTMLInputElement>("textbox", { name: "Area" });
    const phone = screen.getByRole<HTMLInputElement>("textbox", {
      name: "Phone number (optional)",
    });
    const submit = vi.fn();
    familyName.form?.addEventListener("submit", submit);

    fireEvent.click(screen.getByRole("button", { name: "Preview duplicate check" }));

    expect(familyName.validity.valueMissing).toBe(true);
    expect(familyName.validity.customError).toBe(false);
    expect(area.validity.valueMissing).toBe(true);
    expect(phone.validity.valid).toBe(true);
    expect(submit).not.toHaveBeenCalled();
    expect(familyName).toHaveAttribute("aria-invalid", "true");
    expect(invoke).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Check duplicates" })).not.toBeInTheDocument();

    fireEvent.change(familyName, { target: { value: "El Haddad" } });
    expect(familyName).not.toHaveAttribute("aria-invalid");
    expect(area).toHaveAttribute("aria-invalid", "true");
  });

  it("sets and clears native popup messages for the existing custom rules", async () => {
    await renderForm();
    const familyName = screen.getByRole<HTMLInputElement>("textbox", { name: "Family name" });
    const area = screen.getByRole<HTMLInputElement>("textbox", { name: "Area" });
    const phone = screen.getByRole<HTMLInputElement>("textbox", {
      name: "Phone number (optional)",
    });

    fireEvent.change(familyName, { target: { value: "   " } });
    fireEvent.change(area, { target: { value: "   " } });
    fireEvent.change(phone, { target: { value: "invalid" } });
    expect(familyName.validationMessage).toBe("Enter the family name.");
    expect(area.validationMessage).toBe("Enter an area.");
    expect(phone.validationMessage).toMatch(/Enter a Lebanese phone number/);
    expect(screen.queryByText(phone.validationMessage)).not.toBeInTheDocument();

    fireEvent.change(familyName, { target: { value: "أ".repeat(151) } });
    fireEvent.change(area, { target: { value: "أ".repeat(101) } });
    expect(familyName.validity.customError).toBe(true);
    expect(area.validity.customError).toBe(true);

    fireEvent.change(familyName, { target: { value: `${"𐐀".repeat(75)} ${"أ".repeat(75)}` } });
    fireEvent.click(screen.getByRole("button", { name: "Beirut" }));
    fireEvent.change(phone, { target: { value: "" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Data consent received" }));
    expect(familyName.form?.checkValidity()).toBe(true);
  });

  it("preserves the three steps and shows a receipt after successful registration without a phone", async () => {
    invoke.mockResolvedValueOnce(savedResponse());
    await renderForm();
    const familyName = screen.getByRole("textbox", { name: "Family name" });
    const area = screen.getByRole("textbox", { name: "Area" });
    const suggestion = screen.getByRole("button", { name: "Tripoli" });
    const consent = screen.getByRole("checkbox", { name: "Data consent received" });

    expect(consent).not.toBeChecked();
    expect(consent).toHaveAccessibleDescription(/registration for aid delivery/);
    fireEvent.change(familyName, { target: { value: "El Haddad" } });
    fireEvent.click(suggestion);

    expect(area).toHaveValue("Tripoli");
    expect(suggestion).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("8/150")).toBeVisible();
    expect(screen.getByText("7/100")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Cancel" })).not.toBeInTheDocument();
    const submitButton = screen.getByRole("button", { name: "Preview duplicate check" });
    const submit = vi.fn();
    (familyName as HTMLInputElement).form?.addEventListener("submit", submit);
    fireEvent.click(submitButton);
    expect(consent).toBeRequired();
    expect(consent).toBeInvalid();
    expect(submit).not.toHaveBeenCalled();

    fireEvent.click(consent);
    fireEvent.click(submitButton);

    expect(await screen.findByRole("heading", { name: "Check duplicates" })).toHaveFocus();
    expect(screen.getByText(/Possible duplicates are checked when you register/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirmation" }));
    expect(screen.getByRole("heading", { name: "Confirm & register" })).toHaveFocus();
    expect(screen.getByText("El Haddad")).toBeVisible();
    expect(screen.getByText("Not provided")).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Register household" }));

    const result = await screen.findByRole("status", { name: "Registration result" });
    expect(result).toHaveTextContent("Household registered");
    expect(result).toHaveTextContent(saved.id);
    expect(result).not.toHaveTextContent(saved.qr_token);
    expect(await screen.findByRole("img", { name: "Household pickup QR card" })).toBeVisible();
    expect(toDataURL).toHaveBeenCalledWith("aidledger:v1:" + saved.qr_token, expect.any(Object));
    expect(screen.getByRole("link", { name: "View beneficiaries" })).toHaveAttribute(
      "href",
      ROUTES.beneficiaries,
    );
    expect(result).not.toHaveTextContent("Possible duplicate matches");
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      "register-beneficiary",
      expect.objectContaining({
        method: "POST",
        body: { family_name: "El Haddad", area: "Tripoli" },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Register another household" }));
    expect(await screen.findByRole("textbox", { name: "Family name" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Area" })).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: "Data consent received" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Tripoli" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByText("0/150")).toBeVisible();
    expect(screen.getByText("0/100")).toBeVisible();

    expect(result).not.toBeInTheDocument();
  });

  it("treats possible duplicates as warnings on a successful registration", async () => {
    invoke.mockResolvedValueOnce(
      savedResponse({
        ...saved,
        possible_duplicates: [
          { beneficiary_id: "06a270a0-ad12-414e-88cf-883732d1e99c", review_status: "pending" },
        ],
      }),
    );
    await renderForm();
    fireEvent.click(goToConfirmation());

    const result = await screen.findByRole("status", { name: "Registration result" });
    expect(result).toHaveTextContent("Household registered");
    expect(result).toHaveTextContent("Possible duplicate matches (1). Pending coordinator review.");
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      "register-beneficiary",
      expect.objectContaining({
        method: "POST",
        body: { family_name: "Haddad", area: "Saida", phone: "+9613123456" },
      }),
    );
  });

  it.each([
    [400, /request was rejected/],
    [401, /Your session has expired/],
    [403, /does not have permission/],
    [500, /server could not confirm registration/],
  ])("handles HTTP %s and preserves entered details", async (status, message) => {
    const response = Response.json({ success: false, error: "private API details" }, { status });
    invoke.mockResolvedValueOnce({ data: null, error: new FunctionsHttpError(response), response });
    await renderForm();
    fireEvent.click(goToConfirmation());

    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByText(/private API details/)).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Registration result" })).not.toBeInTheDocument();
    expect(screen.getByText("03 123 456")).toBeVisible();
    expect(invoke).toHaveBeenCalledOnce();
    if (status === 500) {
      expect(screen.getByRole("button", { name: "Retry original registration" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
      expect(screen.getByRole("link", { name: "Check beneficiaries" })).toBeVisible();
      return;
    }
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("textbox", { name: "Family name" })).toHaveValue("Haddad");
    expect(screen.getByRole("textbox", { name: "Area" })).toHaveValue("Saida");
    expect(screen.getByRole("textbox", { name: "Phone number (optional)" })).toHaveValue(
      "03 123 456",
    );
    expect(screen.getByRole("checkbox", { name: "Data consent received" })).toBeChecked();
  });

  it("keeps details after a network failure and blocks resubmission until the outcome is checked", async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: new FunctionsFetchError(new Error("network")),
    });
    await renderForm();
    fireEvent.click(goToConfirmation());

    expect(await screen.findByText(/Connection interrupted/)).toBeVisible();
    expect(screen.getByText("03 123 456")).toBeVisible();
    expect(invoke).toHaveBeenCalledOnce();
    const submit = screen.getByRole("button", { name: "Retry original registration" });
    expect(submit).toBeEnabled();
    expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "Check beneficiaries" })).toHaveAttribute(
      "href",
      ROUTES.beneficiaries,
    );
    expect(screen.getByRole("button", { name: "Check registration status" })).toBeVisible();
    expect(invoke).toHaveBeenCalledOnce();
    expect(screen.queryByText("Household registered")).not.toBeInTheDocument();
  });

  it("allows a deliberate retry after a definite validation rejection", async () => {
    const response = Response.json({ success: false, error: "Invalid input" }, { status: 400 });
    invoke
      .mockResolvedValueOnce({ data: null, error: new FunctionsHttpError(response), response })
      .mockResolvedValueOnce(savedResponse());
    await renderForm();
    fireEvent.click(goToConfirmation());
    expect(await screen.findByText(/request was rejected/)).toBeVisible();
    const submit = screen.getByRole("button", { name: "Register household" });
    expect(submit).toBeEnabled();
    expect(screen.queryByRole("link", { name: "Check beneficiaries" })).not.toBeInTheDocument();
    fireEvent.click(submit);
    expect(await screen.findByText("Household registered")).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["malformed result", savedResponse({ ...saved, qr_token: null })],
    [
      "unexpected duplicate review status",
      savedResponse({
        ...saved,
        possible_duplicates: [{ beneficiary_id: saved.id, review_status: "confirmed" }],
      }),
    ],
    [
      "failure payload with a success status",
      {
        ...savedResponse(),
        data: { success: false, error: "Private response details" },
      },
    ],
    ["wrong status", savedResponse(saved, 202)],
  ])("shows an error for a %s", async (_name, response) => {
    invoke.mockResolvedValueOnce(response);
    await renderForm();
    fireEvent.click(goToConfirmation());

    expect(await screen.findByText(/registration response could not be verified/)).toBeVisible();
    expect(screen.queryByText("Household registered")).not.toBeInTheDocument();
    expect(screen.queryByText("Private response details")).not.toBeInTheDocument();
    expect(screen.getByText("03 123 456")).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry original registration" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "Check beneficiaries" })).toBeVisible();
  });

  it("shows pending feedback and blocks repeat submissions until the request settles", async () => {
    const result = Promise.withResolvers<ReturnType<typeof savedResponse>>();
    invoke.mockReturnValueOnce(result.promise);
    await renderForm();
    const button = goToConfirmation();
    fireEvent.click(button);

    const loading = screen.getByRole("status");
    expect(loading).toHaveTextContent("Loading...");
    expect(loading).toHaveTextContent("Just a moment, please.");
    expect(button).toHaveAccessibleName("Registering…");
    expect(button).toBeDisabled();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    fireEvent.click(button);
    expect(invoke).toHaveBeenCalledOnce();
    expect(screen.queryByText("Household registered")).not.toBeInTheDocument();

    result.resolve(savedResponse());
    expect(await screen.findByText("Household registered")).toBeVisible();
    expect(loading).not.toBeInTheDocument();
    expect(invoke).toHaveBeenCalledOnce();
  });
});
