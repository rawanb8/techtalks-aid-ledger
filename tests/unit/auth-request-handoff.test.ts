// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createStaffHandoff,
  readStaffHandoff,
  hasStaffHandoffKey,
} from "../../src/lib/auth/request-handoff";
const staff = {
  userId: "synthetic-staff",
  role: "coordinator" as const,
  user: { name: "Synthetic Coordinator", email: "synthetic@example.test" },
};
const cookies = [
  { name: "session", value: "synthetic-session" },
  { name: "preference", value: "light" },
];
beforeEach(() => vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", "e".repeat(43)));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it("round-trips a fresh assertion with order-independent cookie binding", () => {
  expect(readStaffHandoff(createStaffHandoff(staff, cookies), [...cookies].reverse())).toEqual(
    staff,
  );
});
it("rejects modified assertions, different session cookies and malformed input", () => {
  const value = createStaffHandoff(staff, cookies)!;
  expect(readStaffHandoff(value, [{ name: "session", value: "other" }])).toBeNull();
  const [body, tag] = value.split(".");
  const changed = Buffer.from(
    JSON.stringify({ issuedAt: Date.now(), staff: { ...staff, role: "volunteer" } }),
  ).toString("base64url");
  for (const invalid of [null, "", body, `${changed}.${tag}`, `${body}.bad`, "x".repeat(5000)])
    expect(readStaffHandoff(invalid, cookies)).toBeNull();
});
it("falls back when absent, invalid or independently rotated keys cannot authenticate the assertion", () => {
  const value = createStaffHandoff(staff, cookies)!;
  for (const key of [undefined, "short", "f".repeat(43)]) {
    vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", key);
    expect(readStaffHandoff(value, cookies)).toBeNull();
  }
  vi.stubEnv("AIDLEDGER_STAFF_HANDOFF_SECRET", undefined);
  expect(hasStaffHandoffKey()).toBe(false);
  expect(createStaffHandoff(staff, cookies)).toBeNull();
});
it("rejects expired or implausibly future assertions", () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const value = createStaffHandoff(staff, cookies)!;
  clock.mockReturnValue(now + 15_001);
  expect(readStaffHandoff(value, cookies)).toBeNull();
  clock.mockReturnValue(now - 1001);
  expect(readStaffHandoff(value, cookies)).toBeNull();
});
