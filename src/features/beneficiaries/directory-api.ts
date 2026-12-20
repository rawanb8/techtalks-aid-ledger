import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { isBeneficiaryStatus, type DirectoryBeneficiary } from "../../types/beneficiary";
export type { DirectoryBeneficiary } from "../../types/beneficiary";

function parseHouseholds(data: unknown, includePhone = true): DirectoryBeneficiary[] | null {
  if (!Array.isArray(data)) return null;
  const records: DirectoryBeneficiary[] = [];
  for (const row of data) {
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      typeof row.id !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id) ||
      typeof row.family_name !== "string" ||
      !row.family_name.trim() ||
      typeof row.area !== "string" ||
      !row.area.trim() ||
      (includePhone && row.phone !== null && typeof row.phone !== "string") ||
      !isBeneficiaryStatus(row.status)
    )
      return null;
    records.push({
      id: row.id,
      family_name: row.family_name,
      area: row.area,
      phone: includePhone ? row.phone : null,
      status: row.status,
    });
  }
  return records;
}

const fields = "id, family_name, area, phone, status";

/** Public-key, staff-session reads only. RLS remains the authority. */
export async function readBeneficiaries(includePhone = true): Promise<DirectoryBeneficiary[]> {
  const supabase = getSupabaseBrowserClient();
  const records: DirectoryBeneficiary[] = [];
  // Do not silently truncate the directory at PostgREST's default row limit.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase
      .from("beneficiaries")
      .select(includePhone ? fields : "id, family_name, area, status")
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + 499);
    const page = parseHouseholds(data, includePhone);
    if (error || !page)
      throw new Error("Could not load beneficiaries. Please refresh and try again.");
    records.push(...page);
    if (page.length < 500) return records;
  }
}

export async function readReviewHouseholds(ids: string[]): Promise<DirectoryBeneficiary[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("beneficiaries")
    .select(fields)
    .in("id", ids);
  const records = parseHouseholds(data);
  const expected = new Set(ids);
  if (
    error ||
    !records ||
    records.length !== expected.size ||
    new Set(records.map((row) => row.id)).size !== expected.size ||
    records.some((row) => !expected.has(row.id))
  ) {
    throw new Error("Could not refresh household statuses.");
  }
  return records;
}

export function searchBeneficiaries(records: DirectoryBeneficiary[], search: string) {
  // Registration storage tidies repeated whitespace; recovery hints may still
  // contain the original form text.
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const query = normalize(search);
  return records.filter(
    (record) => normalize(record.family_name).includes(query) || record.id.toLowerCase() === query,
  );
}
