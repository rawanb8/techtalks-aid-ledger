import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BeneficiaryRegistrationForm } from "../../../src/features/beneficiaries/BeneficiaryRegistrationForm";

describe("beneficiary registration form", () => {
  afterEach(() => {
    window.history.replaceState(null, "", window.location.pathname);
  });

  it("blocks submission with native validation", () => {
    render(<BeneficiaryRegistrationForm />);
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
    expect(screen.getByRole("status", { name: "Validation result" })).toBeEmptyDOMElement();
    expect(screen.queryByRole("heading", { name: /Check these details/ })).not.toBeInTheDocument();

    fireEvent.change(familyName, { target: { value: "El Haddad" } });
    expect(familyName).not.toHaveAttribute("aria-invalid");
    expect(area).toHaveAttribute("aria-invalid", "true");
  });

  it("sets and clears native popup messages for the existing custom rules", () => {
    render(<BeneficiaryRegistrationForm />);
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

  it("updates counters and suggestions and validates a demo with no phone", async () => {
    render(<BeneficiaryRegistrationForm />);
    const familyName = screen.getByRole("textbox", { name: "Family name" });
    const area = screen.getByRole("textbox", { name: "Area" });
    const suggestion = screen.getByRole("button", { name: "Tripoli" });
    const consent = screen.getByRole("checkbox", { name: "Data consent received" });

    expect(consent).not.toBeChecked();
    expect(consent).toHaveAccessibleDescription(/securely stored for aid delivery/);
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

    expect(await screen.findByRole("button", { name: "Validating…" })).toBeDisabled();
    expect(await screen.findByRole("heading", { name: "Check duplicates" })).toHaveFocus();
    expect(screen.getByText(/Duplicate checking is unavailable/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirmation" }));
    expect(screen.getByRole("heading", { name: "Confirm & register" })).toHaveFocus();
    expect(screen.getByText("El Haddad")).toBeVisible();
    expect(screen.getByText("Not provided")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Complete demo" }));

    const validatedButton = screen.getByRole("button", { name: "Details validated" });
    const result = screen.getByRole("status", { name: "Validation result" });
    expect(result).toHaveTextContent("Household details validated!");
    expect(result).toHaveTextContent(
      "All required information passed validation. No record has been saved.",
    );
    expect(screen.getByRole("textbox", { name: "Family name" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Area" })).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: "Data consent received" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Tripoli" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByText("0/150")).toBeVisible();
    expect(screen.getByText("0/100")).toBeVisible();

    fireEvent.change(screen.getByRole("textbox", { name: "Area" }), {
      target: { value: "Beirut" },
    });
    expect(validatedButton).toHaveAccessibleName("Preview duplicate check");
    expect(result).toBeEmptyDOMElement();
  });

  it("shows a simulated error and can retry with the same details", async () => {
    render(<BeneficiaryRegistrationForm />);

    fireEvent.change(screen.getByRole("textbox", { name: "Family name" }), {
      target: { value: "Haddad" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Saida" }));
    const phone = screen.getByRole("textbox", { name: "Phone number (optional)" });
    fireEvent.change(phone, { target: { value: "03 123 456" } });
    const consent = screen.getByRole("checkbox", { name: "Data consent received" });
    fireEvent.click(consent);
    window.history.replaceState(null, "", "?simulateError=1");
    fireEvent.click(screen.getByRole("button", { name: "Preview duplicate check" }));

    expect(await screen.findByText(/Simulated error/)).toBeVisible();
    expect(screen.getByRole("status", { name: "Validation result" })).toBeEmptyDOMElement();
    expect(screen.getByRole("textbox", { name: "Area" })).toHaveValue("Saida");
    expect(phone).toHaveValue("03 123 456");
    expect(consent).toBeChecked();

    window.history.replaceState(null, "", window.location.pathname);
    fireEvent.click(screen.getByRole("button", { name: "Preview duplicate check" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue to confirmation" }));
    expect(screen.getByText("03 123 456")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Complete demo" }));
    expect(screen.getByText("Household details validated!")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Phone number (optional)" })).toHaveValue("");
  });
});
