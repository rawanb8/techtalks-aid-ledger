import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PickupQrCard } from "../../src/features/pickups/PickupQrCard";

vi.mock("qrcode", () => ({ toDataURL: vi.fn(async () => "data:image/png;base64,cG5n") }));

describe("pickup card download", () => {
  it("offers a local PNG after generating the opaque QR", async () => {
    render(<PickupQrCard token="20000000-0000-4000-8000-000000000001" />);
    const link = await screen.findByRole("link", { name: "Download QR (PNG)" });
    expect(link).toHaveAttribute("href", "data:image/png;base64,cG5n");
    expect(link).toHaveAttribute("download", "aidledger-pickup-qr.png");
  });
  it("does not offer a download for an invalid token", () => {
    render(<PickupQrCard token="invalid" />);
    expect(screen.queryByRole("link", { name: "Download QR (PNG)" })).toBeNull();
  });
});
