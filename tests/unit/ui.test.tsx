import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  Alert,
  Button,
  FormField,
  Input,
  MediaSlot,
  buttonStyles,
  fieldDescribedBy,
} from "../../src/components/ui";

afterEach(() => {
  cleanup();
});

describe("Button", () => {
  it("defaults to type=button and the primary style", () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("bg-primary");
  });

  it("lets a className override the size", () => {
    expect(buttonStyles({ variant: "accent", className: "h-14" })).toContain("h-14");
    expect(buttonStyles({ variant: "accent", className: "h-14" })).not.toContain("h-11");
  });
});

describe("FormField + Input", () => {
  it("connects label, input and error", () => {
    const error = "Family name is required.";
    render(
      <FormField id="family_name" label="Family name" required error={error}>
        <Input
          id="family_name"
          invalid
          aria-describedby={fieldDescribedBy("family_name", { error })}
        />
      </FormField>,
    );
    const input = screen.getByLabelText(/family name/i);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("family_name-error");
    expect(screen.getByRole("alert").textContent).toContain(error);
  });

  it("marks optional fields and shows hints", () => {
    render(
      <FormField id="phone" label="Phone" hint="Leave empty if the family has no phone.">
        <Input id="phone" aria-describedby={fieldDescribedBy("phone", { hint: "x" })} />
      </FormField>,
    );
    expect(screen.getByText("Optional")).toBeTruthy();
    expect(screen.getByLabelText(/phone/i).getAttribute("aria-describedby")).toBe("phone-hint");
  });
});

describe("Alert", () => {
  it("announces danger alerts immediately", () => {
    render(<Alert tone="danger" title="Aid already collected for this round." />);
    expect(screen.getByRole("alert").textContent).toContain("Aid already collected");
  });
});

describe("MediaSlot", () => {
  it("shows a calm pattern until a source is given", () => {
    const { container } = render(<MediaSlot kind="illustration" />);
    const slot = container.querySelector("[data-media-kind]") as HTMLElement;
    expect(slot.dataset.mediaEmpty).toBe("true");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders the image when a source is given", () => {
    const { container } = render(
      <MediaSlot
        kind="image"
        src="/images/distribution.jpg"
        alt="Volunteers at a distribution point"
      />,
    );
    expect(container.querySelector("img")?.getAttribute("alt")).toBe(
      "Volunteers at a distribution point",
    );
  });
});

describe("Pill buttons", () => {
  it("adds the round arrow badge only when asked", () => {
    const { container, rerender } = render(<Button arrow>Plan a round</Button>);
    expect(container.querySelectorAll("button > span")).toHaveLength(1);
    rerender(<Button>Plan a round</Button>);
    expect(container.querySelectorAll("button > span")).toHaveLength(0);
  });
});

describe("MediaSlot fallback and overlay", () => {
  it("shows the fallback until a photo exists, and always shows the overlay", () => {
    render(<MediaSlot kind="image" fallback={<p>Illustration</p>} overlay={<p>Sticker</p>} />);
    expect(screen.getByText("Illustration")).toBeTruthy();
    expect(screen.getByText("Sticker")).toBeTruthy();
  });
});
