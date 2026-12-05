import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UUID } from "../../docs/reference/distribution-contract.types";
import { assignRoundBeneficiaries } from "../../src/features/distributions/distribution-write-api";
import { createAssignmentSubmitter } from "../../src/features/distributions/assignment-api-adapter";

vi.mock("../../src/features/distributions/distribution-write-api", () => ({
  assignRoundBeneficiaries: vi.fn(),
}));

const roundId = "10000000-0000-4000-8000-000000000001" as UUID;
const firstId = "20000000-0000-4000-8000-000000000001" as UUID;
const secondId = "20000000-0000-4000-8000-000000000002" as UUID;
const assign = vi.mocked(assignRoundBeneficiaries);

beforeEach(() => assign.mockReset());

describe("assignment API adapter", () => {
  it("binds the stored round ID and maps newly created assignment receipt rows", async () => {
    assign.mockResolvedValue({
      outcome: "confirmed",
      status: 200,
      data: {
        round: { id: roundId, name: "Round", distribution_date: "2026-12-10", status: "active" },
        added_count: 2,
        already_assigned_count: 0,
        rejected_count: 0,
        assignments: [
          { id: "a", round_id: roundId, beneficiary_id: firstId, assigned_at: "now" },
          { id: "b", round_id: roundId, beneficiary_id: secondId, assigned_at: "now" },
        ],
        stats: { assigned: 2, completed: 0, pending: 2 },
      },
    });
    const submit = createAssignmentSubmitter(roundId);
    await expect(submit([firstId, secondId])).resolves.toEqual({
      status: "confirmed",
      acceptedIds: [firstId, secondId],
    });
    expect(assign).toHaveBeenCalledWith(roundId, [firstId, secondId]);
  });

  it("confirms submitted IDs when the valid receipt includes existing memberships", async () => {
    assign.mockResolvedValue({
      outcome: "confirmed",
      status: 200,
      data: {
        round: { id: roundId, name: "Round", distribution_date: "2026-12-10", status: "active" },
        added_count: 1,
        already_assigned_count: 1,
        rejected_count: 0,
        assignments: [{ id: "a", round_id: roundId, beneficiary_id: firstId, assigned_at: "now" }],
        stats: { assigned: 2, completed: 0, pending: 2 },
      },
    });
    await expect(createAssignmentSubmitter(roundId)([firstId, secondId])).resolves.toEqual({
      status: "confirmed",
      acceptedIds: [firstId, secondId],
    });
  });

  it("preserves rejected beneficiary IDs and contract reasons", async () => {
    assign.mockResolvedValue({
      outcome: "rejected",
      status: 409,
      error: {
        code: "HOUSEHOLDS_NOT_ELIGIBLE",
        message: "Not eligible",
        details: {
          rejected: [{ beneficiary_id: firstId, reason: "household_duplicate" }],
        },
      },
    });
    await expect(createAssignmentSubmitter(roundId)([firstId])).resolves.toEqual({
      status: "rejected",
      code: "HOUSEHOLDS_NOT_ELIGIBLE",
      rejectedHouseholds: [{ beneficiaryId: firstId, reason: "household_duplicate" }],
    });
  });

  it("maps other structured rejections and unknown outcomes", async () => {
    assign.mockResolvedValueOnce({
      outcome: "rejected",
      status: 403,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });
    assign.mockResolvedValueOnce({ outcome: "unknown", status: 503 });
    const submit = createAssignmentSubmitter(roundId);
    await expect(submit([firstId])).resolves.toEqual({ status: "rejected", code: "FORBIDDEN" });
    await expect(submit([firstId])).resolves.toEqual({ status: "unknown" });
  });
});
