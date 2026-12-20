// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  createRoundManagementHandler,
  type RoundManagementDependencies,
} from "../../supabase/functions/manage-distribution-round/handler";
import {
  parseRoundManagementInput,
  parseRoundManagementResult,
} from "../../supabase/functions/_shared/round-management";

const actor = "a2110000-0000-4000-8000-000000000001";
const roundId = "a2112000-0000-4000-8000-000000000001";
const itemId = "a2113000-0000-4000-8000-000000000001";
const round = {
  id: roundId,
  name: "Synthetic R3 round",
  distribution_date: "2026-12-13",
  status: "planned",
};
const transition = { action: "transition", round_id: roundId, status: "active" };
const item = { id: itemId, round_id: roundId, item_name: "Rice", quantity_per_family: 2 };
const create = {
  action: "create_item",
  round_id: roundId,
  item_name: "Rice",
  quantity_per_family: 2,
};
const deps = {
  allowedOrigins: ["https://app.example.test"],
  verifyUser: vi.fn<RoundManagementDependencies["verifyUser"]>(),
  findStaff: vi.fn<RoundManagementDependencies["findStaff"]>(),
  transition: vi.fn<RoundManagementDependencies["transition"]>(),
  item: vi.fn<RoundManagementDependencies["item"]>(),
};
const handler = createRoundManagementHandler(deps);
const post = (body: unknown = transition, headers: Record<string, string> = {}) =>
  handler(
    new Request("https://api.example.test/functions/v1/manage-distribution-round", {
      method: "POST",
      headers: {
        Authorization: "Bearer synthetic-session",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
async function failure(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const data = await response.json();
  expect(data).toEqual({ success: false, error: { code, message: expect.any(String) } });
  expect(JSON.stringify(data)).not.toMatch(/secret|synthetic-session|qr_token|verified_by/);
}
beforeEach(() => {
  vi.resetAllMocks();
  deps.verifyUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
  deps.findStaff.mockResolvedValue({ data: { role: "coordinator" }, error: null });
  deps.transition.mockResolvedValue({
    data: { round: { ...round, status: "active" } },
    error: null,
  });
  deps.item.mockResolvedValue({ data: { round, item }, error: null });
});

describe("protected distribution management contract", () => {
  it.each(["active", "completed", "cancelled"])(
    "returns confirmed transition to %s with session actor",
    async (status) => {
      deps.transition.mockResolvedValueOnce({
        data: { round: { ...round, status }, secret: "secret" },
        error: null,
      });
      const response = await post({ ...transition, round_id: roundId.toUpperCase(), status });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        data: { round: { ...round, status } },
      });
      expect(deps.transition).toHaveBeenCalledExactlyOnceWith({
        p_round_id: roundId,
        p_status: status,
        p_actor: actor,
      });
      expect(deps.item).not.toHaveBeenCalled();
      expect(deps.findStaff).toHaveBeenCalledExactlyOnceWith(actor);
    },
  );
  it("normalizes ASCII padding and creates one planned item", async () => {
    const response = await post({ ...create, item_name: " Rice " });
    expect(await response.json()).toEqual({ success: true, data: { round, item } });
    expect(deps.item).toHaveBeenCalledExactlyOnceWith({
      p_round_id: roundId,
      p_action: "create",
      p_item_id: null,
      p_item_name: "Rice",
      p_quantity_per_family: 2,
      p_actor: actor,
    });
  });
  it("updates the requested item only", async () => {
    const response = await post({ ...create, action: "update_item", item_id: itemId });
    expect(response.status).toBe(200);
    expect(deps.item).toHaveBeenCalledExactlyOnceWith({
      p_round_id: roundId,
      p_action: "update",
      p_item_id: itemId,
      p_item_name: "Rice",
      p_quantity_per_family: 2,
      p_actor: actor,
    });
  });
  it("deletes the requested planned item without accepting unrelated fields", async () => {
    deps.item.mockResolvedValueOnce({
      data: { round, removed_item_id: itemId, qr_token: "secret" },
      error: null,
    });
    expect(
      await (await post({ action: "delete_item", round_id: roundId, item_id: itemId })).json(),
    ).toEqual({ success: true, data: { round, removed_item_id: itemId } });
    expect(deps.item).toHaveBeenCalledExactlyOnceWith({
      p_round_id: roundId,
      p_action: "delete",
      p_item_id: itemId,
      p_item_name: null,
      p_quantity_per_family: null,
      p_actor: actor,
    });
  });
  it.each([1, 2147483647])("accepts the INTEGER quantity boundary %s", (quantity_per_family) => {
    expect(parseRoundManagementInput({ ...create, quantity_per_family })).toEqual({
      ...create,
      quantity_per_family,
    });
  });
  it("preserves item-name case and Unicode code-point length", () => {
    expect(parseRoundManagementInput({ ...create, item_name: "🍚".repeat(100) })).not.toBeNull();
    expect(parseRoundManagementInput({ ...create, item_name: "🍚".repeat(101) })).toBeNull();
    expect(parseRoundManagementInput({ ...create, item_name: "rice" })?.action).toBe("create_item");
  });
});

describe("authorization, strict input and safe failures", () => {
  it.each(["", "Basic secret", "Bearer", "Bearer a b"])(
    "denies malformed bearer %j before lookup",
    async (Authorization) => {
      await failure(await post({ bad: "secret" }, { Authorization }), 401, "SIGN_IN_REQUIRED");
      expect(deps.verifyUser).not.toHaveBeenCalled();
      expect(deps.transition).not.toHaveBeenCalled();
    },
  );
  it.each(["expired", "invalid"])("denies %s sessions", async () => {
    deps.verifyUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 401 } });
    await failure(await post(), 401, "SIGN_IN_REQUIRED");
    expect(deps.findStaff).not.toHaveBeenCalled();
  });
  it.each(["volunteer", "unknown", null])(
    "denies profile %j before input or round disclosure",
    async (role) => {
      deps.findStaff.mockResolvedValue({ data: role ? { role } : null, error: null });
      for (const body of [
        transition,
        { ...transition, round_id: crypto.randomUUID() },
        { bad: "secret" },
      ])
        await failure(await post(body), 403, "FORBIDDEN");
      expect(deps.transition).not.toHaveBeenCalled();
      expect(deps.item).not.toHaveBeenCalled();
    },
  );
  it.each([
    null,
    [],
    {},
    { ...transition, round_id: "bad" },
    { ...transition, status: "unknown" },
    { ...transition, p_actor: actor },
    { ...transition, actor },
    { ...transition, role: "coordinator" },
    { ...create, item_id: itemId },
    { ...create, item_name: "" },
    { ...create, item_name: "   " },
    { ...create, item_name: "x\ny" },
    { ...create, item_name: "x".repeat(101) },
    { ...create, action: "update_item" },
    { action: "delete_item", round_id: roundId, item_id: "bad" },
    { action: "delete_item", round_id: roundId, item_id: itemId, quantity_per_family: 2 },
    ...[0, -1, 1.5, "2", null, true, 2147483648].map((quantity_per_family) => ({
      ...create,
      quantity_per_family,
    })),
  ])("rejects invalid/extra client input (%#)", async (body) => {
    expect(parseRoundManagementInput(body)).toBeNull();
    await failure(await post(body), 400, "INVALID_INPUT");
    expect(deps.transition).not.toHaveBeenCalled();
    expect(deps.item).not.toHaveBeenCalled();
  });
  it("rejects oversized input before invoking a mutation", async () => {
    await failure(
      await post({ ...create, item_name: "x".repeat(65536) }),
      413,
      "PAYLOAD_TOO_LARGE",
    );
    expect(deps.item).not.toHaveBeenCalled();
  });
  it("rejects broken JSON and wrong content type", async () => {
    await failure(
      await handler(
        new Request("https://api.example.test", {
          method: "POST",
          headers: {
            Authorization: "Bearer synthetic-session",
            "Content-Type": "application/json",
          },
          body: "{",
        }),
      ),
      400,
      "INVALID_INPUT",
    );
    await failure(await post(transition, { "Content-Type": "text/plain" }), 400, "INVALID_INPUT");
  });
  it.each(["GET", "PATCH", "DELETE"])("rejects unsupported method %s", async (method) => {
    const response = await handler(new Request("https://api.example.test", { method }));
    await failure(response, 405, "METHOD_NOT_ALLOWED");
    expect(response.headers.get("Allow")).toBe("POST, OPTIONS");
    expect(deps.verifyUser).not.toHaveBeenCalled();
  });
  it("honors CORS and handles preflight without a backend operation", async () => {
    const response = await handler(
      new Request("https://api.example.test", {
        method: "OPTIONS",
        headers: { Origin: deps.allowedOrigins[0] },
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(deps.allowedOrigins[0]);
    expect(await response.text()).toBe("");
    expect(deps.verifyUser).not.toHaveBeenCalled();
    const denied = await post(transition, { Origin: "https://other.example.test" });
    await failure(denied, 403, "FORBIDDEN");
    expect(denied.headers.has("Access-Control-Allow-Origin")).toBe(false);
  });
  it.each([
    ["AL400", null, 400, "INVALID_INPUT"],
    ["AL403", null, 403, "FORBIDDEN"],
    ["AL404", null, 404, "ROUND_NOT_FOUND"],
    ["AL404", '{"reason":"item_not_found"}', 404, "ITEM_NOT_FOUND"],
    ["AL409", '{"reason":"transition_not_allowed"}', 409, "ROUND_TRANSITION_NOT_ALLOWED"],
    ["AL409", '{"reason":"items_locked"}', 409, "ROUND_ITEMS_LOCKED"],
    ["23505", "secret", 409, "ITEM_ALREADY_EXISTS"],
    ["PGRST202", null, 503, "SERVICE_UNAVAILABLE"],
    ["40001", null, 503, "SERVICE_UNAVAILABLE"],
    ["XX000", "secret", 500, "INTERNAL"],
    ["AL409", "{", 500, "INTERNAL"],
  ])("maps SQL code %s safely (%#)", async (code, details, status, expected) => {
    deps.transition.mockResolvedValueOnce({
      data: null,
      error: { code, details, message: "secret" },
    });
    await failure(await post(), status as number, expected as string);
  });
  it.each(["verifyUser", "findStaff", "transition", "item"] as const)(
    "handles thrown dependency %s without automatic retry",
    async (key) => {
      deps[key].mockRejectedValueOnce(new Error("secret"));
      await failure(await post(key === "item" ? create : transition), 503, "SERVICE_UNAVAILABLE");
      expect(deps[key]).toHaveBeenCalledTimes(1);
    },
  );
  it("distinguishes Auth/profile outages from denial", async () => {
    deps.verifyUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 503 } });
    await failure(await post(), 503, "SERVICE_UNAVAILABLE");
    deps.findStaff.mockResolvedValueOnce({ data: null, error: { message: "secret" } });
    await failure(await post(), 503, "SERVICE_UNAVAILABLE");
  });
  it("supports a configured shared limiter without inventing a rate", async () => {
    const rateLimit = vi
      .fn()
      .mockResolvedValueOnce({ allowed: false, retryAfter: 1.1 })
      .mockResolvedValueOnce({ allowed: false, retryAfter: Infinity });
    const limited = createRoundManagementHandler({ ...deps, rateLimit });
    const req = () =>
      new Request("https://api.example.test", {
        method: "POST",
        headers: {
          Authorization: "Bearer synthetic-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(transition),
      });
    const response = await limited(req());
    await failure(response, 429, "RATE_LIMITED");
    expect(response.headers.get("Retry-After")).toBe("2");
    await failure(await limited(req()), 503, "SERVICE_UNAVAILABLE");
    expect(deps.transition).not.toHaveBeenCalled();
  });
  it.each([
    null,
    {},
    { round: { ...round, id: itemId, status: "active" } },
    { round },
    { round: { ...round, status: "active", distribution_date: "2026-02-30" } },
  ])("withholds malformed transition receipts (%#)", async (data) => {
    deps.transition.mockResolvedValueOnce({ data, error: null });
    await failure(await post(), 500, "INTERNAL");
  });
  it("withholds item receipts from the wrong round, state, item or values", () => {
    const input = parseRoundManagementInput({ ...create, action: "update_item", item_id: itemId })!;
    for (const data of [
      null,
      { round: { ...round, status: "active" }, item },
      { round, item: { ...item, id: actor } },
      { round, item: { ...item, quantity_per_family: 3 } },
      { round, item: { ...item, round_id: actor } },
    ])
      expect(parseRoundManagementResult(data, input)).toBeNull();
    const removal = parseRoundManagementInput({
      action: "delete_item",
      round_id: roundId,
      item_id: itemId,
    })!;
    expect(parseRoundManagementResult({ round, removed_item_id: actor }, removal)).toBeNull();
  });
});

it("serves synthetic API requests over loopback HTTP (mock RPC, no database claim)", async () => {
  const server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
      const response = await handler(
        new Request("https://api.example.test" + incoming.url, {
          method: incoming.method,
          headers: {
            Authorization: incoming.headers.authorization ?? "",
            "Content-Type": incoming.headers["content-type"] ?? "",
          },
          body: Buffer.concat(chunks).toString(),
        }),
      );
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing loopback address");
  const url = `http://127.0.0.1:${address.port}/functions/v1/manage-distribution-round`;
  try {
    const send = (body: unknown, token = "synthetic-session") =>
      fetch(url, {
        method: "POST",
        headers: {
          Authorization: token ? `Bearer ${token}` : "",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const ok = await send(transition);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      success: true,
      data: { round: { ...round, status: "active" } },
    });
    await failure(await send({ ...create, quantity_per_family: 0 }), 400, "INVALID_INPUT");
    await failure(await send(transition, ""), 401, "SIGN_IN_REQUIRED");
    deps.findStaff.mockResolvedValueOnce({ data: { role: "volunteer" }, error: null });
    await failure(await send(transition), 403, "FORBIDDEN");
    expect(deps.transition).toHaveBeenCalledTimes(1);
    expect(deps.item).not.toHaveBeenCalled();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

it.each(["cancelled", "completed"])(
  "enforces terminal-transition authorization and conflicts for %s",
  async (status) => {
    const body = { ...transition, status };
    deps.findStaff.mockResolvedValueOnce({ data: { role: "volunteer" }, error: null });
    await failure(await post(body), 403, "FORBIDDEN");
    await failure(await post(body, { Authorization: "" }), 401, "SIGN_IN_REQUIRED");
    expect(deps.transition).not.toHaveBeenCalled();
    deps.transition.mockResolvedValueOnce({
      data: null,
      error: { code: "AL409", details: '{"reason":"transition_not_allowed"}' },
    });
    await failure(await post(body), 409, "ROUND_TRANSITION_NOT_ALLOWED");
    expect(deps.transition).toHaveBeenCalledExactlyOnceWith({
      p_round_id: roundId,
      p_status: status,
      p_actor: actor,
    });
  },
);

it.each([
  create,
  { ...create, action: "update_item", item_id: itemId },
  { action: "delete_item", round_id: roundId, item_id: itemId },
])("guards item operation %j before mutation and preserves lock conflicts", async (body) => {
  deps.findStaff.mockResolvedValueOnce({ data: { role: "volunteer" }, error: null });
  await failure(await post(body), 403, "FORBIDDEN");
  await failure(await post(body, { Authorization: "" }), 401, "SIGN_IN_REQUIRED");
  expect(deps.item).not.toHaveBeenCalled();
  deps.item.mockResolvedValueOnce({
    data: null,
    error: { code: "AL409", details: '{"reason":"items_locked"}' },
  });
  await failure(await post(body), 409, "ROUND_ITEMS_LOCKED");
  expect(deps.item).toHaveBeenCalledOnce();
  expect(deps.transition).not.toHaveBeenCalled();
});
