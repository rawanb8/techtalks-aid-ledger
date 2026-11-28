import { assignmentUnavailableReason } from "./assignment-preview";
import type { DemoBeneficiary } from "./types";

export type BeneficiarySort =
  "name-asc" | "name-desc" | "area-asc" | "area-desc" | "newest" | "oldest";
export interface BeneficiaryQuery {
  search: string;
  area: string;
  eligibility: "all" | "eligible" | "ineligible";
  status: "all" | DemoBeneficiary["status"];
  duplicateReview: "all" | "none" | "pending" | "confirmed";
  assignment: "all" | "assigned" | "unassigned";
  selectedOnly: boolean;
  sort: BeneficiarySort;
}
export const DEFAULT_BENEFICIARY_QUERY: BeneficiaryQuery = {
  search: "",
  area: "",
  eligibility: "all",
  status: "all",
  duplicateReview: "all",
  assignment: "all",
  selectedOnly: false,
  sort: "name-asc",
};
export const EMPTY_ID_SET: ReadonlySet<string> = new Set<string>();
export const normalizeSearch = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/** Build once per data source; replace this boundary with a server query later. */
export function indexBeneficiaries(records: readonly DemoBeneficiary[]) {
  return [...new Map(records.map((record) => [record.id, record])).values()].map((record) => ({
    record,
    search: normalizeSearch(`${record.family_name} ${record.id} ${record.area}`),
  }));
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
export function queryBeneficiaries(
  index: ReturnType<typeof indexBeneficiaries>,
  query: BeneficiaryQuery,
  assignedIds: ReadonlySet<string>,
  selectedIds: ReadonlySet<string> = EMPTY_ID_SET,
): DemoBeneficiary[] {
  const words = normalizeSearch(query.search).split(" ").filter(Boolean);
  const matches = index
    .filter(({ record, search }) => {
      const eligible = !assignmentUnavailableReason(record, assignedIds);
      return (
        words.every((word) => search.includes(word)) &&
        (!query.area || record.area === query.area) &&
        (query.eligibility === "all" || eligible === (query.eligibility === "eligible")) &&
        (query.status === "all" || record.status === query.status) &&
        (query.duplicateReview === "all" ||
          (query.duplicateReview === "confirmed"
            ? record.status === "duplicate"
            : query.duplicateReview === "pending"
              ? Boolean(record.pendingDuplicateReview) && record.status !== "duplicate"
              : !record.pendingDuplicateReview && record.status !== "duplicate")) &&
        (query.assignment === "all" ||
          assignedIds.has(record.id) === (query.assignment === "assigned")) &&
        (!query.selectedOnly || selectedIds.has(record.id))
      );
    })
    .map(({ record }) => record);
  return matches.sort((a, b) => {
    let comparison: number;
    switch (query.sort) {
      case "area-asc":
      case "area-desc":
        comparison =
          collator.compare(a.area, b.area) || collator.compare(a.family_name, b.family_name);
        break;
      case "newest":
      case "oldest":
        comparison = (a.created_at ?? "").localeCompare(b.created_at ?? "");
        break;
      default:
        comparison = collator.compare(a.family_name, b.family_name);
    }
    if (["name-desc", "area-desc", "newest"].includes(query.sort)) comparison *= -1;
    return comparison || collator.compare(a.id, b.id);
  });
}

export function paginate<T>(records: readonly T[], requestedPage: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(records.length / pageSize));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  const startIndex = (page - 1) * pageSize;
  return {
    rows: records.slice(startIndex, startIndex + pageSize),
    page,
    pageCount,
    start: records.length === 0 ? 0 : startIndex + 1,
    end: Math.min(startIndex + pageSize, records.length),
    total: records.length,
  };
}

export function selectEligibleIds(
  selected: ReadonlySet<string>,
  candidates: readonly DemoBeneficiary[],
  assignedIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const next = new Set(selected);
  for (const candidate of candidates)
    if (!assignmentUnavailableReason(candidate, assignedIds)) next.add(candidate.id);
  return next;
}
