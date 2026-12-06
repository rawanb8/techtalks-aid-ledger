// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AssignReceipt,
  CreateReceipt,
} from "../../docs/reference/distribution-contract.types";
import {
  assignRoundBeneficiaries,
  createDistribution,
} from "../../src/features/distributions/distribution-write-api";

const browserClient = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: browserClient,
}));

const baseUrl = "https://distribution-test.supabase.co";
const transport = vi.fn<typeof fetch>();
const roundId = "10000000-0000-4000-8000-000000000001";
const beneficiaryId = "20000000-0000-4000-8000-000000000001";
const otherBeneficiaryId = "20000000-0000-4000-8000-000000000002";
const idempotencyKey = "30000000-0000-4000-8000-000000000001";
const createInput = { name: "Winter aid", distribution_date: "2026-12-10" };
const createWithAssignment = { ...createInput, beneficiary_ids: [beneficiaryId] };
const created: CreateReceipt = {
  round: { id: roundId, ...createInput, status: "planned" },
  added_count: 1,
  already_assigned_count: 0,
  rejected_count: 0,
  assignments: [
    {
      id: "40000000-0000-4000-8000-000000000001",
      round_id: roundId,
      beneficiary_id: beneficiaryId,
      assigned_at: "2026-12-05T10:00:00.123456+00:00",
    },
  ],
  stats: { assigned: 1, completed: 0, pending: 1 },
  replayed: false,
};
const assigned: AssignReceipt = {
  round: { ...created.round, status: "active" },
  added_count: 1,
  already_assigned_count: 1,
  rejected_count: 0,
  assignments: created.assignments,
  stats: { assigned: 5, completed: 2, pending: 3 },
};
const ineligible = {
  code: "HOUSEHOLDS_NOT_ELIGIBLE",
  message: "Some households cannot be assigned.",
  details: { rejected: [{ beneficiary_id: beneficiaryId, reason: "household_duplicate" }] },
};

function successful(data: AssignReceipt | CreateReceipt, status: number) {
  return Response.json({ success: true, data }, { status });
}

function requestAt(index = 0) {
  return new Request(...transport.mock.calls[index]);
}

beforeEach(() => {
  transport.mockReset();
  browserClient.mockReset();
  browserClient.mockReturnValue(
    createClient(baseUrl, "test-public-key", {
      auth: { autoRefreshToken: false, persistSession: false },
      accessToken: async () => "synthetic-coordinator-session",
      global: { fetch: transport },
    }),
  );
});

describe("distribution write client", () => {
  it("uses the pinned credential even if the SDK reads a switched session during dispatch", async () => {
    let switchedSession!: (token: string) => void;
    const readCurrentToken = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce("synthetic-original-coordinator")
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            switchedSession = resolve;
          }),
      );
    browserClient.mockReturnValue(
      createClient(baseUrl, "test-public-key", {
        accessToken: readCurrentToken,
        global: { fetch: transport },
      }),
    );
    transport.mockResolvedValueOnce(successful(created, 201));
    const result = createDistribution(createWithAssignment, {
      idempotencyKey,
      accessToken: "synthetic-original-coordinator",
    });
    await vi.waitFor(() => expect(readCurrentToken).toHaveBeenCalledTimes(2));
    switchedSession("synthetic-switched-coordinator");

    expect(await result).toMatchObject({ outcome: "confirmed", status: 201 });
    expect(requestAt().headers.get("Authorization")).toBe("Bearer synthetic-original-coordinator");
  });

  it("posts API-05 with the authenticated session and caller's key, then recognizes an explicit replay", async () => {
    const replayed = { ...created, replayed: true };
    transport
      .mockResolvedValueOnce(successful(created, 201))
      .mockResolvedValueOnce(successful(replayed, 200));

    expect(await createDistribution(createWithAssignment, { idempotencyKey })).toEqual({
      outcome: "confirmed",
      status: 201,
      data: created,
    });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await createDistribution(createWithAssignment, { idempotencyKey })).toEqual({
      outcome: "confirmed",
      status: 200,
      data: replayed,
    });
    expect(transport).toHaveBeenCalledTimes(2);
    for (const request of [requestAt(), requestAt(1)]) {
      expect(request.url).toBe(`${baseUrl}/functions/v1/create-distribution`);
      expect(request.method).toBe("POST");
      expect(request.headers.get("Authorization")).toBe("Bearer synthetic-coordinator-session");
      expect(request.headers.get("Content-Type")).toBe("application/json");
      expect(request.headers.get("Idempotency-Key")).toBe(idempotencyKey);
      expect(await request.json()).toEqual(createWithAssignment);
    }
  });

  it.each([{ ids: undefined }, { ids: [] }])(
    "supports creating a round without assignments (%j)",
    async ({ ids }) => {
      const receipt = {
        ...created,
        added_count: 0,
        assignments: [],
        stats: { assigned: 0, completed: 0, pending: 0 },
      };
      transport.mockResolvedValueOnce(successful(receipt, 201));
      expect(
        await createDistribution({ ...createInput, beneficiary_ids: ids }, { idempotencyKey }),
      ).toEqual({ outcome: "confirmed", status: 201, data: receipt });
      const payload: unknown = await requestAt().json();
      if (ids === undefined) expect(payload).toEqual(createInput);
      else expect(payload).toEqual({ ...createInput, beneficiary_ids: [] });
    },
  );

  it("posts API-08 with the supplied IDs and accepts a receipt including an already-assigned household", async () => {
    const ids = [beneficiaryId, otherBeneficiaryId, beneficiaryId];
    transport.mockResolvedValueOnce(successful(assigned, 200));
    expect(await assignRoundBeneficiaries(roundId, ids)).toEqual({
      outcome: "confirmed",
      status: 200,
      data: assigned,
    });
    expect(transport).toHaveBeenCalledTimes(1);
    const request = requestAt();
    expect(request.url).toBe(`${baseUrl}/functions/v1/manage-round-assignment`);
    expect(request.method).toBe("POST");
    expect(request.headers.get("Authorization")).toBe("Bearer synthetic-coordinator-session");
    expect(request.headers.has("Idempotency-Key")).toBe(false);
    expect(await request.json()).toEqual({
      action: "assign",
      round_id: roundId,
      beneficiary_ids: ids,
    });
  });

  it("accepts retained memberships that are neither completed nor collectible pending", async () => {
    const corrected = { ...assigned, stats: { assigned: 5, completed: 2, pending: 1 } };
    transport.mockResolvedValueOnce(successful(corrected, 200));
    expect(await assignRoundBeneficiaries(roundId, [beneficiaryId, otherBeneficiaryId])).toEqual({
      outcome: "confirmed",
      status: 200,
      data: corrected,
    });
  });
  it("confirms a batch containing only existing memberships without new assignment rows", async () => {
    const noOp: AssignReceipt = {
      ...assigned,
      added_count: 0,
      already_assigned_count: 2,
      assignments: [],
    };
    transport.mockResolvedValueOnce(successful(noOp, 200));

    expect(await assignRoundBeneficiaries(roundId, [beneficiaryId, otherBeneficiaryId])).toEqual({
      outcome: "confirmed",
      status: 200,
      data: noOp,
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("reads a structured conflict from the SDK's non-2xx response", async () => {
    transport.mockResolvedValueOnce(
      Response.json({ success: false, error: ineligible }, { status: 409 }),
    );
    expect(await assignRoundBeneficiaries(roundId, [beneficiaryId])).toEqual({
      outcome: "rejected",
      status: 409,
      error: ineligible,
    });
  });

  it("returns only the approved fields from a structured error without details", async () => {
    const error = { code: "FORBIDDEN", message: "Only coordinators can create a round." };
    transport.mockResolvedValueOnce(
      Response.json(
        { success: false, error: { ...error, hint: "Unapproved diagnostic field" } },
        { status: 403 },
      ),
    );

    expect(await createDistribution(createWithAssignment, { idempotencyKey })).toStrictEqual({
      outcome: "rejected",
      status: 403,
      error,
    });
  });

  it("strips unapproved fields from the error, details, and rejected beneficiary rows", async () => {
    transport.mockResolvedValueOnce(
      Response.json(
        {
          success: false,
          error: {
            ...ineligible,
            hint: "Unapproved error field",
            details: {
              diagnostic: "Unapproved detail field",
              rejected: ineligible.details.rejected.map((row) => ({
                ...row,
                internalStatus: "Unapproved beneficiary field",
              })),
            },
          },
        },
        { status: 409 },
      ),
    );

    expect(await assignRoundBeneficiaries(roundId, [beneficiaryId])).toStrictEqual({
      outcome: "rejected",
      status: 409,
      error: ineligible,
    });
  });

  it.each([
    [400, "INVALID_INPUT"],
    [401, "SIGN_IN_REQUIRED"],
    [403, "FORBIDDEN"],
    [409, "IDEMPOTENCY_KEY_REUSED"],
    [429, "RATE_LIMITED"],
  ])("returns HTTP %i with %s as a definite rejection", async (status, code) => {
    const error = { code, message: "The request was rejected." };
    const retryAfter = status === 429 ? { retryAfter: "30" } : {};
    transport.mockResolvedValueOnce(
      Response.json(
        { success: false, error },
        { status, headers: status === 429 ? { "Retry-After": "30" } : undefined },
      ),
    );
    expect(await createDistribution(createWithAssignment, { idempotencyKey })).toEqual({
      outcome: "rejected",
      status,
      error,
      ...retryAfter,
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("leaves a lost response unknown and does not replay either write", async () => {
    transport.mockRejectedValue(new TypeError("Synthetic response lost"));
    expect(await createDistribution(createWithAssignment, { idempotencyKey })).toEqual({
      outcome: "unknown",
    });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await assignRoundBeneficiaries(roundId, [beneficiaryId])).toEqual({
      outcome: "unknown",
    });
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it.each([
    [500, "INTERNAL"],
    [503, "SERVICE_UNAVAILABLE"],
  ])("leaves HTTP %i from the server unknown", async (status, code) => {
    transport.mockResolvedValueOnce(
      Response.json({ success: false, error: { code, message: "Uncertain result." } }, { status }),
    );
    expect(await createDistribution(createWithAssignment, { idempotencyKey })).toEqual({
      outcome: "unknown",
      status,
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    [200, { ...created, replayed: false }],
    [201, { ...created, replayed: true }],
    [202, created],
    [201, { ...created, assignments: [] }],
    [201, { ...created, round: { ...created.round, distribution_date: "2026-02-30" } }],
    [201, { ...created, stats: { assigned: 1, completed: 1, pending: 1 } }],
  ])("leaves a malformed create receipt with HTTP %i unknown", async (status, data) => {
    transport.mockResolvedValueOnce(successful(data, status));
    expect(await createDistribution(createWithAssignment, { idempotencyKey })).toEqual({
      outcome: "unknown",
      status,
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: 201, replayed: false },
    { status: 200, replayed: true },
  ])(
    "leaves a create receipt for a different date unknown on HTTP $status",
    async ({ status, replayed }) => {
      const receipt = {
        ...created,
        round: { ...created.round, distribution_date: "2026-12-11" },
        replayed,
      };
      transport.mockResolvedValueOnce(successful(receipt, status));

      expect(await createDistribution(createWithAssignment, { idempotencyKey })).toEqual({
        outcome: "unknown",
        status,
      });
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects confirmation from an assignment receipt for a different round", async () => {
    transport.mockResolvedValueOnce(successful(assigned, 200));
    expect(
      await assignRoundBeneficiaries(otherBeneficiaryId, [beneficiaryId, otherBeneficiaryId]),
    ).toEqual({ outcome: "unknown", status: 200 });
  });

  it.each([
    { code: "FORBIDDEN", message: "Wrong HTTP status for this code." },
    { ...ineligible, details: { rejected: [{ beneficiary_id: beneficiaryId, reason: "other" }] } },
    {
      ...ineligible,
      details: { rejected: [{ beneficiary_id: otherBeneficiaryId, reason: "not_found" }] },
    },
  ])("treats malformed structured errors as unknown", async (error) => {
    transport.mockResolvedValueOnce(Response.json({ success: false, error }, { status: 409 }));
    expect(await assignRoundBeneficiaries(roundId, [beneficiaryId])).toEqual({
      outcome: "unknown",
      status: 409,
    });
  });

  it("handles a non-JSON error body without leaking it", async () => {
    transport.mockResolvedValueOnce(new Response("Unstructured gateway response", { status: 403 }));
    expect(await assignRoundBeneficiaries(roundId, [beneficiaryId])).toEqual({
      outcome: "unknown",
      status: 403,
    });
  });
});
