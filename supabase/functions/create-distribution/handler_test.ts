import { createDistributionHandler } from "./handler.ts";

Deno.test(
  "native streaming body cap stops a request without Content-Length before RPC",
  async () => {
    let called = false;
    const handler = createDistributionHandler({
      allowedOrigins: ["https://app.example.test"],
      verifyUser: async () => ({
        data: { user: { id: "10000000-0000-4000-8000-000000000001" } },
        error: null,
      }),
      findStaff: () => Promise.resolve({ data: { role: "coordinator" }, error: null }),
      create: () => {
        called = true;
        throw new Error("Must not dispatch");
      },
    });
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(32769));
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = await handler(
      new Request("https://api.example.test", {
        method: "POST",
        body: stream,
        headers: {
          Authorization: "Bearer synthetic",
          "Content-Type": "application/json",
          "Idempotency-Key": "20000000-0000-4000-8000-000000000001",
        },
      }),
    );
    if (response.status !== 413 || called || !cancelled)
      throw new Error("Streaming cap did not stop/cancel before RPC");
    if ((await response.json()).error.code !== "PAYLOAD_TOO_LARGE")
      throw new Error("Invalid error envelope");
  },
);

Deno.test(
  "preflight is no-store and requires an approved origin without invoking auth",
  async () => {
    const unexpected = () => {
      throw new Error("Preflight called backend");
    };
    const handler = createDistributionHandler({
      allowedOrigins: ["https://app.example.test"],
      verifyUser: unexpected,
      findStaff: unexpected,
      create: unexpected,
    });
    const response = await handler(
      new Request("https://api.example.test", {
        method: "OPTIONS",
        headers: { Origin: "https://app.example.test" },
      }),
    );
    if (
      response.status !== 204 ||
      response.headers.get("Cache-Control") !== "no-store" ||
      !response.headers.get("Access-Control-Allow-Headers")?.includes("idempotency-key")
    )
      throw new Error("Invalid preflight");
  },
);
