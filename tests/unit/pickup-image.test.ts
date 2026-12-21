import { describe, expect, it, vi } from "vitest";
import { decodeQrImage, validateQrImage } from "../../src/features/pickups/pickup-image";

const token = "20000000-0000-4000-8000-000000000001";
const file = () => new File(["image"], "card.png", { type: "image/png" });

describe("uploaded pickup QR", () => {
  it("restricts type and size", () => {
    expect(validateQrImage(new File(["x"], "card.svg", { type: "image/svg+xml" }))).toMatch(/PNG/);
    expect(
      validateQrImage(
        new File([new Uint8Array(5 * 1024 * 1024 + 1)], "card.png", { type: "image/png" }),
      ),
    ).toMatch(/5 MB/);
    expect(validateQrImage(file())).toBeNull();
  });

  it("accepts one opaque AidLedger code and rejects none, multiple, or foreign codes", async () => {
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ close })),
    );
    const detect = vi.fn();
    vi.stubGlobal(
      "BarcodeDetector",
      class {
        detect = detect;
      },
    );
    detect.mockResolvedValueOnce([{ rawValue: `aidledger:v1:${token}` }]);
    await expect(decodeQrImage(file())).resolves.toBe(token);
    detect.mockResolvedValueOnce([]);
    await expect(decodeQrImage(file())).rejects.toThrow(/No QR/);
    detect.mockResolvedValueOnce([
      { rawValue: `aidledger:v1:${token}` },
      { rawValue: `aidledger:v1:${token}` },
    ]);
    await expect(decodeQrImage(file())).rejects.toThrow(/multiple/);
    detect.mockResolvedValueOnce([{ rawValue: "other" }]);
    await expect(decodeQrImage(file())).rejects.toThrow(/valid AidLedger/);
    expect(close).toHaveBeenCalledTimes(4);
    vi.unstubAllGlobals();
  });
});
