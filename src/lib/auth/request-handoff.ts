import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import type { StaffSession } from "./server";

// Internal request header only. Never set this as a public response header.
export const STAFF_HANDOFF_HEADER = "x-aidledger-verified-staff";
type Cookies = readonly { name: string; value: string }[];
export type VerifiedStaffRequest =
  | StaffSession
  | {
      userId: string;
      user: { email?: string };
      role?: undefined;
    };
const maxAgeMs = 15_000;

function key() {
  const value = process.env.AIDLEDGER_STAFF_HANDOFF_SECRET;
  if (!value || !/^[A-Za-z0-9_-]{43,}$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64url");
  return bytes.length >= 32 ? bytes : null;
}

export function hasStaffHandoffKey() {
  return key() !== null;
}

function signature(secret: Buffer, body: string, cookies: Cookies) {
  const scope = cookies
    .map(({ name, value }) => [name, value])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHmac("sha256", secret)
    .update(body)
    .update("\0")
    .update(JSON.stringify(scope))
    .digest();
}

export function createStaffHandoff(staff: VerifiedStaffRequest, cookies: Cookies): string | null {
  const secret = key();
  if (!secret) return null;
  const body = Buffer.from(JSON.stringify({ issuedAt: Date.now(), staff })).toString("base64url");
  if (body.length > 4096) return null;
  return `${body}.${signature(secret, body, cookies).toString("base64url")}`;
}

/** Reuse only the proxy's current-request verification; never cache a role across requests. */
export function readStaffHandoff(
  value: string | null,
  cookies: Cookies,
): VerifiedStaffRequest | null {
  const secret = key();
  if (!secret || !value || value.length > 4200) return null;
  try {
    const parts = value.split(".");
    if (parts.length !== 2) return null;
    const [body, encodedSignature] = parts;
    const received = Buffer.from(encodedSignature, "base64url");
    const expected = signature(secret, body, cookies);
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
    const { issuedAt, staff } = JSON.parse(Buffer.from(body, "base64url").toString());
    const age = Date.now() - issuedAt;
    if (
      !Number.isSafeInteger(issuedAt) ||
      age < -1000 ||
      age > maxAgeMs ||
      !staff ||
      typeof staff.userId !== "string" ||
      !staff.userId ||
      !staff.user ||
      (staff.role !== undefined &&
        (!["coordinator", "volunteer"].includes(staff.role) ||
          typeof staff.user.name !== "string" ||
          !staff.user.name.trim())) ||
      (staff.user.email !== undefined && typeof staff.user.email !== "string")
    )
      return null;
    return staff;
  } catch {
    return null;
  }
}
