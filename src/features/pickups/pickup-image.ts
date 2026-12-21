import { parsePickupCode } from "./pickup-api";

export const MAX_QR_IMAGE_BYTES = 5 * 1024 * 1024;
const formats = new Set(["image/png", "image/jpeg", "image/webp"]);

export function validateQrImage(file: File): string | null {
  if (!formats.has(file.type)) return "Choose a PNG, JPEG, or WebP image.";
  if (!file.size || file.size > MAX_QR_IMAGE_BYTES) return "Choose an image smaller than 5 MB.";
  return null;
}

type Detection = { rawValue: string };
type Detector = new (options: { formats: string[] }) => {
  detect(source: ImageBitmap): Promise<Detection[]>;
};

export async function decodeQrImage(file: File): Promise<string> {
  const invalid = validateQrImage(file);
  if (invalid) throw new Error(invalid);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("The image could not be opened. Choose another image.");
  }
  try {
    const BarcodeDetector = (globalThis as typeof globalThis & { BarcodeDetector?: Detector })
      .BarcodeDetector;
    if (!BarcodeDetector)
      throw new Error("Image QR reading is unavailable in this browser. Use the camera scanner.");
    const codes = await new BarcodeDetector({ formats: ["qr_code"] }).detect(bitmap);
    if (codes.length === 0) throw new Error("No QR code was found in the image.");
    if (codes.length > 1) throw new Error("The image contains multiple QR codes. Choose one card.");
    const token = parsePickupCode(codes[0].rawValue);
    if (!token) throw new Error("This is not a valid AidLedger pickup QR.");
    return token;
  } finally {
    bitmap.close();
  }
}
