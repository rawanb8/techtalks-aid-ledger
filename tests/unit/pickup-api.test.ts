import { describe, expect, it } from "vitest";
import {
  parsePickupCode,
  parsePickupResponse,
  pickupCardPayload,
} from "../../src/features/pickups/pickup-api";

const token = "20000000-0000-4000-8000-000000000001";
const round = "10000000-0000-4000-8000-000000000001";
const time = "2026-12-13T10:00:00Z";
const receipt = {
  success: true,
  data: { status: "completed", pickup_id: token, picked_up_at: time },
};

describe("pickup protocol", () => {
  it("round trips an opaque card and rejects legacy, wrong-version and malformed payloads", () => {
    expect(pickupCardPayload(token)).toBe("aidledger:v1:" + token);
    expect(parsePickupCode(pickupCardPayload(token)!)).toBe(token);
    for (const code of [
      token,
      "aidledger:v2:" + token,
      "aidledger:v1:invalid",
      "aidledger:v1:" + token + " ",
    ])
      expect(parsePickupCode(code)).toBeNull();
  });

  it("requires a matching round and minimal authorized fields for eligibility", () => {
    const data = {
      status: "eligible",
      round_id: round,
      household: { family_name: "Synthetic Cedar", area: "North" },
    };
    expect(parsePickupResponse("check", round, 200, { success: true, data }, null)).toEqual({
      kind: "eligible",
      familyName: "Synthetic Cedar",
      area: "North",
    });
    expect(parsePickupResponse("check", token, 200, { success: true, data }, null)).toEqual({
      kind: "unknown",
    });
    expect(
      parsePickupResponse(
        "check",
        round,
        200,
        {
          success: true,
          data: {
            ...data,
            household: { ...data.household, phone: "private" },
          },
        },
        null,
      ),
    ).toEqual({ kind: "unknown" });
  });

  it("distinguishes successful confirmation, earlier pickup and pending reconciliation", () => {
    expect(parsePickupResponse("confirm", round, 201, receipt, null)).toEqual({
      kind: "recorded",
      pickedUpAt: time,
    });
    expect(parsePickupResponse("confirm", round, 200, receipt, null)).toEqual({ kind: "unknown" });
    expect(
      parsePickupResponse(
        "status",
        round,
        200,
        { success: true, data: { status: "pending" } },
        null,
      ),
    ).toEqual({ kind: "pending" });
    expect(
      parsePickupResponse(
        "status",
        round,
        200,
        {
          success: true,
          data: {
            status: "completed",
            picked_up_at: time,
          },
        },
        null,
      ),
    ).toEqual({ kind: "stored", pickedUpAt: time });
  });

  it("requires the authorized duplicate timestamp and treats a server failure as uncertain", () => {
    const error = { code: "ALREADY_COLLECTED", message: "Already collected." };
    expect(parsePickupResponse("confirm", round, 409, { success: false, error }, null)).toEqual({
      kind: "unknown",
    });
    expect(
      parsePickupResponse(
        "confirm",
        round,
        409,
        {
          success: false,
          error: {
            ...error,
            details: { picked_up_at: time },
          },
        },
        null,
      ),
    ).toEqual({ kind: "rejected", code: "ALREADY_COLLECTED", pickedUpAt: time });
    expect(
      parsePickupResponse(
        "confirm",
        round,
        503,
        {
          success: false,
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Service unavailable.",
          },
        },
        null,
      ),
    ).toEqual({ kind: "unknown" });
    expect(
      parsePickupResponse(
        "check",
        round,
        429,
        {
          success: false,
          error: {
            code: "RATE_LIMITED",
            message: "Please wait.",
          },
        },
        "12",
      ),
    ).toEqual({ kind: "rejected", code: "RATE_LIMITED", retryAfter: 12 });
  });
});
