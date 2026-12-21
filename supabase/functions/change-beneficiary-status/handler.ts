import { isRecord } from "../_shared/distribution-creation.ts";
import { readDistributionBody } from "../_shared/distribution-http.ts";
import {
  lifecycleErrors,
  parseLifecycleReceipt,
  parseLifecycleRequest,
} from "../_shared/beneficiary-lifecycle.ts";
import type { CreationDependencies } from "../create-distribution/handler.ts";
import { retryAfterSeconds, type MutationRateLimit } from "../_shared/mutation-rate-limit.ts";

type Dependencies = Pick<CreationDependencies, "allowedOrigins" | "verifyUser" | "findStaff"> & {
  change(args: {
    p_beneficiary_id: string;
    p_status: string;
    p_actor: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
  rateLimit?: MutationRateLimit;
};

const dbStatus = { AL400: 400, AL403: 403, AL404: 404, AL409: 409 } as const;

export function createLifecycleHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("Origin");
    const allowed = origin !== null && deps.allowedOrigins.includes(origin);
    const headers = {
      "Cache-Control": "no-store",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      ...(allowed ? { "Access-Control-Allow-Origin": origin } : {}),
    };
    const fail = (status: keyof typeof lifecycleErrors, extra = {}) =>
      Response.json(
        { success: false, error: lifecycleErrors[status] },
        {
          status,
          headers: { ...headers, ...extra },
        },
      );
    if (origin && !allowed) return fail(403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return fail(405, { Allow: "POST, OPTIONS" });
    const token = request.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return fail(401);

    try {
      const auth = await deps.verifyUser(token);
      if (auth.error?.status === 0 || (auth.error?.status ?? 0) >= 500) return fail(503);
      if (auth.error || !auth.data.user) return fail(401);
      const actor = auth.data.user.id;
      const staff = await deps.findStaff(actor);
      if (staff.error) return fail(503);
      if (staff.data?.role !== "coordinator") return fail(403);
      if (deps.rateLimit) {
        const limit = await deps.rateLimit(actor);
        if (!limit.allowed)
          return fail(429, { "Retry-After": retryAfterSeconds(limit.retryAfter) });
      }
      if (
        request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return fail(400);
      const body = await readDistributionBody(request);
      const input = body.valid ? parseLifecycleRequest(body.body) : null;
      if (!input) return fail(400);

      const { data, error } = await deps.change({
        p_beneficiary_id: input.beneficiary_id,
        p_status: input.status,
        p_actor: actor,
      });
      if (error) {
        const code = isRecord(error) && typeof error.code === "string" ? error.code : "";
        return fail(Object.hasOwn(dbStatus, code) ? dbStatus[code as keyof typeof dbStatus] : 503);
      }
      const receipt = parseLifecycleReceipt(data, input);
      if (!receipt) return fail(503);
      return Response.json({ success: true, data: receipt }, { status: 200, headers });
    } catch {
      return fail(503);
    }
  };
}
