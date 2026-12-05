import { describe, expect, it } from "vitest";

import { validateDistribution } from "../../src/features/distributions/distribution-validation";

describe("distribution round validation", () => {
  it.each(["", "   \t\n", "A", "a".repeat(151), "Winter\nFood", "A \u00a0", "Bad\u0085Name"])(
    "rejects an invalid name: %j",
    (name) => {
      const result = validateDistribution({ name, distribution_date: "2026-12-10" });
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.errors.name).toBeTruthy();
    },
  );

  it.each(["AB", "a".repeat(150), "  AB  ", "  Winter   Food\u2003Distribution  "])(
    "accepts and normalizes a valid name: %j",
    (name) => {
      const fields = Object.freeze({ name, distribution_date: "2026-12-10" });
      expect(validateDistribution(fields)).toEqual({
        valid: true,
        payload: { name: name.trim().replace(/\s+/g, " "), distribution_date: "2026-12-10" },
      });
      expect(fields.name).toBe(name);
    },
  );

  it.each([
    "",
    "2025-02-29",
    "2024-02-30",
    "1900-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-01-00",
    "2026-1-01",
    "0000-01-01",
    "10000-01-01",
    "2026-12-10T00:00:00Z",
    " 2026-12-10 ",
    "not-a-date",
  ])("rejects a missing or invalid calendar date: %j", (distribution_date) => {
    const result = validateDistribution({ name: "Winter food", distribution_date });
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.errors.distribution_date).toBeTruthy();
  });

  it.each(["2024-02-29", "2000-02-29", "2020-01-01", "2026-12-10", "0001-01-01", "9999-12-31"])(
    "accepts genuine dates without imposing future-only rules: %s",
    (distribution_date) => {
      expect(validateDistribution({ name: "Winter food", distribution_date })).toEqual({
        valid: true,
        payload: { name: "Winter food", distribution_date },
      });
    },
  );

  it("returns both required field errors together", () => {
    expect(validateDistribution({ name: "", distribution_date: "" })).toEqual({
      valid: false,
      errors: { name: "Enter a round name.", distribution_date: "Enter a distribution date." },
    });
  });
});
