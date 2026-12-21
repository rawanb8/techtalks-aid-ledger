/**
 * AID-229 / AID-256 (AUD-014): one origin rule for browser-facing Edge Functions,
 * matching the rule already used by the distribution, lifecycle, report and QR
 * pickup functions:
 *  - a request whose Origin is on ALLOWED_ORIGINS gets CORS headers for that origin;
 *  - a request from any other Origin (including when the list is empty) is refused (403);
 *  - a request with no Origin (server-to-server, scripts) is not a browser request
 *    and still needs a valid Bearer session like every other call.
 * Origins are compared exactly. Nothing about the request is logged.
 */
export function parseAllowedOrigins(value: string | undefined | null): string[] {
  return (value ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function originPolicy(
  req: Request,
  allowedOrigins: readonly string[],
  methods: string,
  allowHeaders = "authorization, apikey, content-type, x-client-info",
): { allowed: boolean; headers: Record<string, string> } {
  const origin = req.headers.get("Origin");
  const allowed = origin === null || allowedOrigins.includes(origin);
  return {
    allowed,
    headers: {
      Vary: "Origin",
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Allow-Headers": allowHeaders,
      "Access-Control-Expose-Headers": "Retry-After",
      "Access-Control-Max-Age": "86400",
      ...(origin !== null && allowed ? { "Access-Control-Allow-Origin": origin } : {}),
    },
  };
}
