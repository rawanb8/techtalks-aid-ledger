import { describe, expect, it } from "vitest";
import {
  countAreaCharacters,
  countFamilyNameCharacters,
  validateRegistration,
} from "../../../src/features/beneficiaries/registration-validation";

const validFields = { family_name: "Haddad", area: "Beirut", phone: "" };

describe("beneficiary registration validation", () => {
  it("trims names and areas and omits a blank phone from the provisional request", () => {
    expect(
      validateRegistration({ family_name: "  El Haddad ", area: " Beirut  ", phone: " " }),
    ).toEqual({ valid: true, payload: { family_name: "El Haddad", area: "Beirut" } });
  });

  it("counts Unicode characters and excludes whitespace from the family name count", () => {
    expect(countFamilyNameCharacters(" 𐐀 حداد\t ")).toBe(5);
    expect(countAreaCharacters("  A B  ")).toBe(3);
  });

  it.each(["", " \t ", " أ ", "أ".repeat(151)])("rejects invalid family name %j", (family_name) => {
    expect(validateRegistration({ ...validFields, family_name })).toMatchObject({
      valid: false,
      errors: { family_name: expect.any(String) },
    });
  });

  it.each(["أ ب", `${"أ".repeat(75)} ${"ب".repeat(75)}`])(
    "accepts family names at the non-whitespace limits",
    (family_name) => {
      expect(validateRegistration({ ...validFields, family_name }).valid).toBe(true);
    },
  );

  it("ignores Unicode separators and counts every letter around the upper limit", () => {
    const family_name = `${"𐐀".repeat(75)}\u00a0\u2003${"ب".repeat(75)}`;
    expect(countFamilyNameCharacters(family_name)).toBe(150);
    expect(validateRegistration({ ...validFields, family_name })).toMatchObject({
      valid: true,
      payload: { family_name },
    });
    expect(validateRegistration({ ...validFields, family_name: `${family_name}ب` })).toMatchObject({
      valid: false,
      errors: { family_name: expect.any(String) },
    });
  });

  it.each(["  ", "أ".repeat(101)])("rejects invalid area %j", (area) => {
    expect(validateRegistration({ ...validFields, area })).toMatchObject({
      valid: false,
      errors: { area: expect.any(String) },
    });
  });

  it("accepts an area of 100 characters", () => {
    expect(validateRegistration({ ...validFields, area: "أ".repeat(100) }).valid).toBe(true);
  });

  it.each([
    ["03 123 456", "+9613123456"],
    ["+961 3 123 456", "+9613123456"],
    ["71-123-456", "+96171123456"],
  ])("normalizes the provisional Lebanese format %s", (phone, normalized) => {
    expect(validateRegistration({ ...validFields, phone })).toMatchObject({
      valid: true,
      payload: { phone: normalized },
    });
  });

  it.each(["+44 7123 456 789", "+961 03 123 456", "03 123", "03 HELP", "------"])(
    "rejects invalid phone %s",
    (phone) => {
      expect(validateRegistration({ ...validFields, phone })).toMatchObject({
        valid: false,
        errors: { phone: expect.any(String) },
      });
    },
  );
});
