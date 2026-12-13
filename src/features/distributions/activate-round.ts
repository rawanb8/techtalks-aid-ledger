import { isRecord, isUuid } from "../../../supabase/functions/_shared/distribution-creation";
import { parseRoundManagementResult } from "../../../supabase/functions/_shared/round-management";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";

export type ActivationResult = "confirmed" | "rejected" | "unknown";

export async function activateRound(roundId: string): Promise<ActivationResult> {
  if (!isUuid(roundId)) return "rejected";
  const input = {
    action: "transition",
    round_id: roundId.toLowerCase(),
    status: "active",
  } as const;
  try {
    const client = getSupabaseBrowserClient();
    const auth = await client.auth.getUser();
    if (auth.error || !auth.data.user) return "rejected";
    const result = await client.functions.invoke("manage-distribution-round", { body: input });
    if (
      result.response?.status === 200 &&
      !result.error &&
      isRecord(result.data) &&
      result.data.success === true &&
      parseRoundManagementResult(result.data.data, input)
    ) {
      return "confirmed";
    }
    if (result.error?.context instanceof Response && result.error.context.status < 500)
      return "rejected";
  } catch {
    // A lost response can follow a committed activation. Reconcile through authorized reads.
  }
  return "unknown";
}
