import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import type { BeneficiaryStatus } from "../../types/duplicate-review";

export interface DirectoryBeneficiary {
  id: string;
  family_name: string;
  area: string;
  phone: string | null;
  status: BeneficiaryStatus;
}

const fields = "id, family_name, area, phone, status";

/** Public-key, staff-session reads only. RLS remains the authority. */
export async function readBeneficiaries(): Promise<DirectoryBeneficiary[]> {
  const supabase = getSupabaseBrowserClient();
  const records: DirectoryBeneficiary[] = [];
  // Do not silently truncate the directory at PostgREST's default row limit.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase
      .from("beneficiaries")
      .select(fields)
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + 499);
    if (error || !data)
      throw new Error("Could not load beneficiaries. Please refresh and try again.");
    records.push(...(data as DirectoryBeneficiary[]));
    if (data.length < 500) return records;
  }
}

export async function readReviewHouseholds(ids: string[]): Promise<DirectoryBeneficiary[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("beneficiaries")
    .select(fields)
    .in("id", ids);
  if (error || !data || data.length !== new Set(ids).size) {
    throw new Error("Could not refresh household statuses.");
  }
  return data as DirectoryBeneficiary[];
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
