/**
 * AID-225: server logs carry only fixed event and outcome names, a database
 * error code when it has the expected shape, and a random reference. Never the
 * error object, its message or details, the request, or any household field.
 */
const SAFE_CODE = /^(?:[0-9A-Z]{5}|PGRST\d{3})$/;

export function safeErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as Record<string, unknown>).code;
  return typeof code === "string" && SAFE_CODE.test(code) ? code : undefined;
}

export function logSafeFailure(
  event: string,
  outcome: string,
  error?: unknown,
  log: (line: string) => void = console.error,
): string {
  const ref = crypto.randomUUID();
  const code = safeErrorCode(error);
  log(JSON.stringify({ event, outcome, ...(code ? { code } : {}), ref }));
  return ref;
}
