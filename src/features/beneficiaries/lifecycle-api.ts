import { isRecord } from "../../../supabase/functions/_shared/distribution-creation";
import {
  lifecycleErrors,
  parseLifecycleReceipt,
  type LifecycleRequest,
} from "../../../supabase/functions/_shared/beneficiary-lifecycle";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import { getSupabasePublicConfig } from "../../lib/supabase/config";

export async function changeHouseholdStatus(
  userId: string,
  body: LifecycleRequest,
): Promise<string | null> {
  try {
    const { data, error } = await getSupabaseBrowserClient().auth.getSession();
    if (error || data.session?.user.id !== userId) return lifecycleErrors[401];
    const { url, publicKey } = getSupabasePublicConfig();
    const response = await fetch(new URL("/functions/v1/change-beneficiary-status", url), {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + data.session.access_token,
        apikey: publicKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (response.status === 200) {
      const result: unknown = await response.json();
      if (isRecord(result) && result.success === true && parseLifecycleReceipt(result.data, body))
        return null;
    }
    return Object.hasOwn(lifecycleErrors, response.status)
      ? lifecycleErrors[response.status as keyof typeof lifecycleErrors]
      : lifecycleErrors[503];
  } catch {
    return lifecycleErrors[503];
  }
}
