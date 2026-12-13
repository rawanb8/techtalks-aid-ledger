import { isRecord } from "../_shared/distribution-creation.ts";
import {
  parseReportQuery,
  parseRoundReport,
  reportMessages,
  type RoundReportErrorCode,
  type RoundReportResponse,
} from "../_shared/round-report.ts";
import { databaseFailure, type CreationDependencies } from "../create-distribution/handler.ts";

export interface ReportDependencies extends Pick<
  CreationDependencies,
  "verifyUser" | "findStaff" | "allowedOrigins" | "rateLimit"
> {
  report(args: {
    p_round_id: string;
  }): PromiseLike<{ data: unknown; error: unknown; status?: number }>;
}

function reportFailure(error: unknown, status?: number): [number, RoundReportErrorCode] {
  const code = isRecord(error) ? error.code : undefined;
  if (status === 0 || (status !== undefined && [408, 429, 502, 503, 504].includes(status)))
    return [503, "SERVICE_UNAVAILABLE"];
  if (status === 401 || code === "PGRST301" || code === "PGRST303")
    return [401, "SIGN_IN_REQUIRED"];
  if (code === "AL404") return [404, "ROUND_NOT_FOUND"];
  if (code === "PGRST202" || (typeof code === "string" && code.startsWith("08")))
    return [503, "SERVICE_UNAVAILABLE"];
  // Reuse distribution SQL mappings, but never expose mutation details/messages.
  const mapped = databaseFailure(error, []);
  if (["INVALID_INPUT", "FORBIDDEN", "SERVICE_UNAVAILABLE"].includes(mapped.error.code))
    return [mapped.status, mapped.error.code as RoundReportErrorCode];
  return [500, "INTERNAL"];
}

export function createRoundReportHandler(deps: ReportDependencies) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("Origin");
    const headers = {
      "Cache-Control": "no-store",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Expose-Headers": "Retry-After",
      ...(origin && deps.allowedOrigins.includes(origin)
        ? { "Access-Control-Allow-Origin": origin }
        : {}),
    };
    const respond = (body: RoundReportResponse, status: number, extra = {}) =>
      Response.json(body, { status, headers: { ...headers, ...extra } });
    const fail = (status: number, code: RoundReportErrorCode, extra = {}) =>
      respond({ success: false, error: { code, message: reportMessages[code] } }, status, extra);
    if (origin && !deps.allowedOrigins.includes(origin)) return fail(403, "FORBIDDEN");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "GET") return fail(405, "METHOD_NOT_ALLOWED", { Allow: "GET, OPTIONS" });
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return fail(401, "SIGN_IN_REQUIRED");
    try {
      const auth = await deps.verifyUser(token);
      if (
        auth.error?.status === 0 ||
        auth.error?.status === 429 ||
        (auth.error?.status ?? 0) >= 500
      )
        return fail(503, "SERVICE_UNAVAILABLE");
      if (auth.error || !auth.data.user) return fail(401, "SIGN_IN_REQUIRED");
      const actor = auth.data.user.id;
      const staff = await deps.findStaff(actor);
      if (staff.error) return fail(503, "SERVICE_UNAVAILABLE");
      if (staff.data?.role !== "coordinator") return fail(403, "FORBIDDEN");
      const input = parseReportQuery(new URL(req.url).searchParams);
      // GET bodies are disallowed by Fetch, but reject body framing from gateways too.
      if (
        !input ||
        req.body !== null ||
        req.headers.has("Transfer-Encoding") ||
        (req.headers.has("Content-Length") && req.headers.get("Content-Length") !== "0")
      )
        return fail(400, "INVALID_INPUT");
      if (deps.rateLimit) {
        const limit = await deps.rateLimit(actor);
        if (!limit.allowed) {
          const retryAfter = Math.max(1, Math.ceil(limit.retryAfter));
          if (!Number.isSafeInteger(retryAfter)) return fail(503, "SERVICE_UNAVAILABLE");
          return fail(429, "RATE_LIMITED", {
            "Retry-After": String(retryAfter),
          });
        }
      }
      const result = await deps.report({ p_round_id: input.round_id });
      if (result.error) {
        const [status, code] = reportFailure(result.error, result.status);
        return fail(status, code);
      }
      const report = parseRoundReport(result.data, input.round_id);
      if (!report) return fail(500, "INTERNAL");
      return respond({ success: true, data: report }, 200);
    } catch {
      // No raw errors, tokens, household data or request payloads are logged.
      return fail(503, "SERVICE_UNAVAILABLE");
    }
  };
}
