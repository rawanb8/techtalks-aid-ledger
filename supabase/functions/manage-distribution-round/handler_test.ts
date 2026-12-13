import { createRoundManagementHandler } from "./handler.ts";

Deno.test(
  "API-07/09 native Deno rejects and cancels oversized streams before mutation",
  async () => {
    let invoked = false,
      cancelled = false;
    const mutate = () => {
      invoked = true;
      throw new Error("Unexpected mutation");
    };
    const handler = createRoundManagementHandler({
      allowedOrigins: [],
      verifyUser: async () => ({
        data: { user: { id: "a2110000-0000-4000-8000-000000000001" } },
        error: null,
      }),
      findStaff: async () => ({ data: { role: "coordinator" }, error: null }),
      transition: mutate,
      item: mutate,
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
      throw new Error("Stream limit did not protect the mutation boundary");
  },
);

Deno.test("API-07/09 preflight never invokes auth or business dependencies", async () => {
  const fail = () => {
    throw new Error("Unexpected dependency call");
  };
  const response = await createRoundManagementHandler({
    allowedOrigins: ["https://app.example.test"],
    verifyUser: fail,
    findStaff: fail,
    transition: fail,
    item: fail,
  })(
    new Request("https://api.example.test", {
      method: "OPTIONS",
      headers: { Origin: "https://app.example.test" },
    }),
  );
  if (
    response.status !== 204 ||
    (await response.text()) !== "" ||
    response.headers.get("Cache-Control") !== "no-store"
  )
    throw new Error("Invalid preflight response");
});
