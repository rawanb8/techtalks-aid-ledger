import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isRecord, isUuid } from "../../../supabase/functions/_shared/distribution-creation";
import { ROUTES } from "../../config/routes";
import { requireRouteAccess } from "../../lib/auth/server";
import { getSupabasePublicConfig } from "../../lib/supabase/config";
import { createSupabaseServerClient } from "../../lib/supabase/server";
import { interpretRoundReport, type ReportResult } from "./report";

export async function loadRoundReport(roundId: string): Promise<ReportResult> {
  const actor = await requireRouteAccess(ROUTES.reports);
  if (!isUuid(roundId)) return { status: "not-found" };
  let denied: string | undefined;
  try {
    const store = await cookies();
    const client = createSupabaseServerClient({ getAll: () => store.getAll(), setAll() {} });
    const { data, error } = await client.auth.getSession();
    if (error || !data.session || data.session.user.id !== actor.userId) {
      denied = ROUTES.login;
    } else {
      const { url, publicKey } = getSupabasePublicConfig();
      const endpoint = new URL("functions/v1/round-report", url.replace(/\/?$/, "/"));
      endpoint.searchParams.set("round_id", roundId.toLowerCase());
      const response = await fetch(endpoint, {
        method: "GET",
        headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: publicKey },
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 401) denied = ROUTES.login;
      else if (response.status === 403) denied = ROUTES.dashboard;
      else {
        const body: unknown = await response.json();
        if (response.status === 200) return interpretRoundReport(body, roundId);
        if (isRecord(body) && body.success === false && isRecord(body.error)) {
          if (response.status === 404 && body.error.code === "ROUND_NOT_FOUND")
            return { status: "not-found" };
          if (response.status === 503 && body.error.code === "SERVICE_UNAVAILABLE")
            return { status: "unavailable" };
        }
        return { status: "error" };
      }
    }
  } catch {
    return { status: "error" };
  }
  redirect(denied!);
}
