import { describe, expect, it } from "vitest";
import {
  DEFAULT_BENEFICIARY_QUERY,
  indexBeneficiaries,
  paginate,
  queryBeneficiaries,
  selectEligibleIds,
  type BeneficiaryQuery,
} from "../../src/features/distributions/beneficiary-query";
import {
  MOCK_BENEFICIARIES,
  MOCK_ROUND_ASSIGNMENTS,
} from "../../src/features/distributions/mock-beneficiaries";
import { MOCK_DISTRIBUTIONS } from "../../src/features/distributions/mock-data";

const records = MOCK_BENEFICIARIES.slice(0, 5);
const index = indexBeneficiaries(records);
const assigned = new Set([records[0].id]);
function query(fields: Partial<BeneficiaryQuery>) {
  return queryBeneficiaries(index, { ...DEFAULT_BENEFICIARY_QUERY, ...fields }, assigned);
}

describe("beneficiary query and selection boundaries", () => {
  it.each([
    ["  lAnTeRn   HOUSEHOLD ", [records[0]]],
    [" hh-0003 ", [records[2]]],
    ["  CLOUD    valley ", [records[2]]],
    ["missing", []],
  ])("searches normalized names, IDs and areas: %s", (search, matches) => {
    expect(query({ search })).toEqual(matches);
  });

  it("combines location, eligibility, active status, duplicate review and assignment filters", () => {
    expect(
      query({
        area: records[2].area,
        eligibility: "eligible",
        status: "active",
        duplicateReview: "pending",
        assignment: "unassigned",
      }),
    ).toEqual([records[2]]);
    expect(
      query({ eligibility: "eligible" })
        .map((record) => record.id)
        .sort(),
    ).toEqual([records[1].id, records[2].id].sort());
    expect(query({ status: "inactive" })).toEqual([records[3]]);
    expect(query({ duplicateReview: "confirmed" })).toEqual([records[4]]);
    expect(query({ duplicateReview: "none", assignment: "assigned" })).toEqual([records[0]]);
    expect(query({ area: records[2].area, status: "inactive" })).toEqual([]);
    expect(
      queryBeneficiaries(
        index,
        { ...DEFAULT_BENEFICIARY_QUERY, selectedOnly: true },
        assigned,
        new Set([records[2].id]),
      ),
    ).toEqual([records[2]]);
  });

  it.each(["name", "area"] as const)(
    "sorts %s ascending and descending without mutating the source",
    (field) => {
      const before = structuredClone(records);
      const asc = query({ sort: `${field}-asc` });
      const desc = query({ sort: `${field}-desc` });
      expect(desc).toEqual([...asc].reverse());
      const key = field === "name" ? "family_name" : "area";
      for (let i = 1; i < asc.length; i++)
        expect(asc[i - 1][key].localeCompare(asc[i][key])).toBeLessThanOrEqual(0);
      expect(records).toEqual(before);
    },
  );

  it("sorts registration timestamps and deduplicates record IDs", () => {
    expect(query({ sort: "oldest" })).toEqual(records);
    expect(query({ sort: "newest" })).toEqual([...records].reverse());
    expect(indexBeneficiaries([...records, records[0]])).toHaveLength(5);
  });

  it("paginates at 25, 50 and 100 rows, clamps shrinking results and handles empty matches", () => {
    for (const pageSize of [25, 50, 100]) {
      const result = paginate(MOCK_BENEFICIARIES, 2, pageSize);
      expect(result.rows).toHaveLength(pageSize);
      expect(result.start).toBe(pageSize + 1);
      expect(result.end).toBe(pageSize * 2);
      expect(result.pageCount).toBe(500 / pageSize);
    }
    expect(paginate(records, 20, 25)).toMatchObject({ page: 1, start: 1, end: 5, pageCount: 1 });
    expect(paginate([], 10, 25)).toMatchObject({ page: 1, rows: [], start: 0, end: 0 });
  });

  it("bulk selection excludes inactive, duplicate and assigned records, preserves hidden IDs and deduplicates", () => {
    const selected = new Set(["outside-filter"]);
    const next = selectEligibleIds(selected, [...records, records[1]], assigned);
    expect([...next].sort()).toEqual(["outside-filter", records[1].id, records[2].id].sort());
    expect(selected.size).toBe(1);
  });

  it("has 500 deterministic unique fictitious records and consistent existing assignment counts", () => {
    expect(MOCK_BENEFICIARIES).toHaveLength(500);
    expect(new Set(MOCK_BENEFICIARIES.map((record) => record.id)).size).toBe(500);
    for (const round of MOCK_DISTRIBUTIONS) {
      expect(new Set(MOCK_ROUND_ASSIGNMENTS[round.id]).size).toBe(round.assigned);
      expect(round.assignedBeneficiaryIds).toEqual(MOCK_ROUND_ASSIGNMENTS[round.id]);
      expect(round.completed).toBeLessThanOrEqual(round.assigned);
      for (const id of round.assignedBeneficiaryIds ?? [])
        expect(MOCK_BENEFICIARIES.find((record) => record.id === id)?.status).toBe("active");
    }
  });
});
