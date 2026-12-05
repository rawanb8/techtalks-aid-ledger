import { createAssignmentHandler } from "./handler.ts";

Deno.test("API-08 stream is bounded before an assignment RPC", async () => {
  let invoked = false,
    cancelled = false;
  const handler = createAssignmentHandler({
    allowedOrigins: [],
    verifyUser: async () => ({
      data: { user: { id: "10000000-0000-4000-8000-000000000001" } },
      error: null,
    }),
    findStaff: async () => ({ data: { role: "coordinator" }, error: null }),
    assign: () => {
      invoked = true;
      throw new Error("Unexpected RPC");
    },
  });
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
      headers: { Authorization: "Bearer synthetic", "Content-Type": "application/json" },
      body: stream,
    }),
  );
  if (
    response.status !== 413 ||
    invoked ||
    !cancelled ||
    (await response.json()).error.code !== "PAYLOAD_TOO_LARGE"
  )
    throw new Error("Invalid body limit behavior");
});

Deno.test("API-08 preflight never calls the business operation", async () => {
  const fail = () => {
    throw new Error("Unexpected backend call");
  };
  const response = await createAssignmentHandler({
    allowedOrigins: ["https://app.example.test"],
    verifyUser: fail,
    findStaff: fail,
    assign: fail,
  })(
    new Request("https://api.example.test", {
      method: "OPTIONS",
      headers: { Origin: "https://app.example.test" },
    }),
  );
  if (response.status !== 204 || response.headers.get("Cache-Control") !== "no-store")
    throw new Error("Invalid preflight");
});
