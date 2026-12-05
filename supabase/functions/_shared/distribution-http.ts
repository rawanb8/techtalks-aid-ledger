/** Bound bytes before decoding/parsing, including chunked requests. No request logging. */
export async function readDistributionBody(
  req: Request,
): Promise<{ valid: true; body: unknown } | { valid: false; status: 400 | 413 }> {
  const cap = 64 * 1024;
  if (Number(req.headers.get("Content-Length")) > cap) return { valid: false, status: 413 };
  const reader = req.body?.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    raw = "";
  try {
    if (reader)
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > cap) {
          await reader.cancel();
          return { valid: false, status: 413 };
        }
        raw += decoder.decode(value, { stream: true });
      }
    raw += decoder.decode();
    return { valid: true, body: JSON.parse(raw) };
  } catch {
    return { valid: false, status: 400 };
  }
}
