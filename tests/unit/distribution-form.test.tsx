import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useState } from "react";
import { DistributionForm as FieldsForm } from "../../src/features/distributions/components/DistributionForm";

function DistributionForm(props: {
  onCreate: (
    fields: import("../../src/features/distributions/distribution-validation").DistributionFields,
  ) => void;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState({ name: "", distribution_date: "" });
  return (
    <FieldsForm
      onContinue={props.onCreate}
      onCancel={props.onCancel}
      fields={fields}
      onChange={setFields}
    />
  );
}

afterEach(cleanup);

describe("distribution creation form", () => {
  it("associates inline errors with required inputs and focuses the first invalid field", () => {
    const onCreate = vi.fn();
    render(<DistributionForm onCreate={onCreate} onCancel={vi.fn()} />);
    const name = screen.getByRole("textbox", { name: "Round name" });
    const date = screen.getByLabelText(/^Distribution date/);
    const form = screen.getByRole("form", { name: "Round details" });
    expect(name).toBeRequired();
    expect(date).toBeRequired();

    fireEvent.submit(form);
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAttribute("aria-describedby", "round-name-error");
    expect(name).toHaveAccessibleDescription("Enter a round name.");
    expect(date).toHaveAttribute("aria-invalid", "true");
    expect(date).toHaveAccessibleDescription("Enter a distribution date.");
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(onCreate).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: "  Winter food  " } });
    expect(name).not.toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAttribute("aria-describedby", "round-name-hint");
    expect(name).toHaveValue("  Winter food  ");
    fireEvent.submit(form);
    expect(date).toHaveFocus();
    expect(name).toHaveValue("  Winter food  ");
    expect(onCreate).not.toHaveBeenCalled();

    fireEvent.change(date, { target: { value: "2024-02-29" } });
    expect(date).not.toHaveAttribute("aria-invalid", "true");
    expect(date).not.toHaveAttribute("aria-describedby");
    fireEvent.submit(form);
    expect(onCreate).toHaveBeenCalledExactlyOnceWith({
      name: "Winter food",
      distribution_date: "2024-02-29",
    });
    fireEvent.submit(form);
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("revalidates an erroneous name on edit without discarding values", () => {
    const onCreate = vi.fn();
    render(<DistributionForm onCreate={onCreate} onCancel={vi.fn()} />);
    const name = screen.getByRole("textbox", { name: "Round name" });
    const date = screen.getByLabelText(/^Distribution date/);
    fireEvent.change(name, { target: { value: "A" } });
    fireEvent.change(date, { target: { value: "2026-12-10" } });
    fireEvent.submit(screen.getByRole("form"));
    expect(name).toHaveAccessibleDescription("Use 2 to 150 characters for the round name.");
    expect(name).toHaveValue("A");
    expect(date).toHaveValue("2026-12-10");
    fireEvent.change(name, { target: { value: "   " } });
    expect(name).toHaveAccessibleDescription("Enter a round name.");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("cancels without submitting the form", () => {
    const onCreate = vi.fn();
    const onCancel = vi.fn();
    render(<DistributionForm onCreate={onCreate} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCreate).not.toHaveBeenCalled();
  });
});
