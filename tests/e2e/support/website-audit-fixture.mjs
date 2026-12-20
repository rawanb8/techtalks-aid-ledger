// Opt-in loopback fixture for interactive website auditing. Domain persistence
// below is synthetic in-memory state, not PostgreSQL or hosted evidence.
import { randomUUID } from "node:crypto";
import { createRegistrationHandler } from "../../../supabase/functions/register-beneficiary/handler.ts";
import { createLifecycleHandler } from "../../../supabase/functions/change-beneficiary-status/handler.ts";
import { createRoundManagementHandler } from "../../../supabase/functions/manage-distribution-round/handler.ts";

export function createWebsiteAuditFixture({
  user,
  volunteerUser,
  token,
  volunteerToken,
  households,
  rounds,
  readRows,
  filterRounds,
}) {
  const receipts = new Map(),
    reviews = new Map(),
    items = new Map();
  const dependencies = {
    allowedOrigins: ["http://localhost:3100"],
    verifyUser: async (value) => ({
      data: { user: value === token ? user : value === volunteerToken ? volunteerUser : null },
      error: null,
    }),
    findStaff: async (id) => ({
      data: { role: id === user.id ? "coordinator" : "volunteer" },
      error: null,
    }),
  };
  const registration = createRegistrationHandler({
    ...dependencies,
    recover: async ({ p_actor, p_idempotency_key }) => ({
      data: receipts.get(`${p_actor}:${p_idempotency_key}`)?.data ?? null,
      error: null,
    }),
    cancel: async ({ p_actor, p_idempotency_key }) => {
      const key = `${p_actor}:${p_idempotency_key}`;
      if (!receipts.has(key))
        receipts.set(key, { data: { status: "cancelled", request_key: p_idempotency_key } });
      return { data: receipts.get(key).data, error: null };
    },
    register: async (args) => {
      const key = `${args.p_registered_by}:${args.p_idempotency_key}`;
      const payload = JSON.stringify([args.p_family_name, args.p_area, args.p_phone]);
      const prior = receipts.get(key);
      if (prior?.data.status === "cancelled") return { data: null, error: { code: "AL410" } };
      if (prior)
        return prior.payload === payload
          ? { data: { ...prior.data, replayed: true }, error: null }
          : { data: null, error: { code: "AL409" } };
      const match = [...households.values()].find(
        (row) =>
          row.area === args.p_area &&
          args.p_family_name.toLowerCase().includes(row.family_name.toLowerCase()),
      );
      const row = {
        id: randomUUID(),
        family_name: args.p_family_name,
        area: args.p_area,
        phone: args.p_phone,
        status: "active",
        created_at: new Date().toISOString(),
        qr_token: randomUUID(),
      };
      households.set(row.id, row);
      if (match) {
        const id = randomUUID();
        reviews.set(id, {
          review_id: id,
          review_status: "pending",
          match_score: 0.95,
          match_reasons: ["similar_name", "same_area"],
          flagged_at: row.created_at,
          reviewed_at: null,
          reviewed_by_name: null,
          beneficiary_id: row.id,
          family_name: row.family_name,
          phone: row.phone,
          area: row.area,
          beneficiary_status: row.status,
          registered_at: row.created_at,
          registered_by_name: "Synthetic Auditor",
          matched_beneficiary_id: match.id,
          matched_family_name: match.family_name,
          matched_phone: match.phone ?? null,
          matched_area: match.area,
          matched_status: match.status,
          matched_registered_at: match.created_at,
        });
      }
      const data = {
        id: row.id,
        family_name: row.family_name,
        status: "active",
        qr_token: row.qr_token,
        possible_duplicates: match ? [{ beneficiary_id: match.id, review_status: "pending" }] : [],
      };
      receipts.set(key, { payload, data });
      return { data: { ...data, replayed: false }, error: null };
    },
  });
  const lifecycle = createLifecycleHandler({
    ...dependencies,
    change: async ({ p_beneficiary_id, p_status }) => {
      const row = households.get(p_beneficiary_id);
      if (!row) return { data: null, error: { code: "AL404" } };
      if (row.status === "duplicate" || row.status === p_status)
        return { data: null, error: { code: "AL409" } };
      row.status = p_status;
      return {
        data: { beneficiary_id: row.id, status: row.status, changed_at: new Date().toISOString() },
        error: null,
      };
    },
  });
  const management = createRoundManagementHandler({
    ...dependencies,
    transition: async ({ p_round_id, p_status }) => {
      const round = rounds.get(p_round_id);
      if (!round) return { data: null, error: { code: "AL404" } };
      if (!(
        (round.status === "planned" && ["active", "cancelled"].includes(p_status)) ||
        (round.status === "active" && p_status === "completed")
      ))
        return { data: null, error: { code: "AL409" } };
      round.status = p_status;
      return { data: { round }, error: null };
    },
    item: async ({ p_round_id, p_action, p_item_id, p_item_name, p_quantity_per_family }) => {
      const round = rounds.get(p_round_id);
      if (!round) return { data: null, error: { code: "AL404" } };
      if (round.status !== "planned") return { data: null, error: { code: "AL409" } };
      if (p_action === "delete") {
        items.delete(p_item_id);
        return { data: { round, removed_item_id: p_item_id }, error: null };
      }
      const item = {
        id: p_item_id ?? randomUUID(),
        round_id: p_round_id,
        item_name: p_item_name,
        quantity_per_family: p_quantity_per_family,
      };
      items.set(item.id, item);
      return { data: { round, item }, error: null };
    },
  });
  return async (request, response, url) => {
    const staff =
      request.headers.authorization === `Bearer ${token}`
        ? "coordinator"
        : request.headers.authorization === `Bearer ${volunteerToken}`
          ? "volunteer"
          : null;
    if (url.pathname === "/auth/v1/logout") {
      response.writeHead(204);
      response.end();
      return true;
    }
    if (url.pathname === "/rest/v1/distribution_rounds" && staff) {
      const rows = filterRounds(url.searchParams).filter(
        (round) => staff === "coordinator" || round.status === "active",
      );
      readRows(request, response, url.searchParams, rows);
      return true;
    }
    if (url.pathname === "/rest/v1/round_items" && staff === "coordinator") {
      const id = url.searchParams.get("round_id")?.replace(/^eq\./, "");
      readRows(
        request,
        response,
        url.searchParams,
        [...items.values()].filter((item) => item.round_id === id),
      );
      return true;
    }
    if (url.pathname === "/rest/v1/beneficiaries" && staff) {
      const ids = url.searchParams.get("id")?.match(/[0-9a-f-]{36}/g);
      const rows = [...households.values()]
        .filter((row) => !ids || ids.includes(row.id))
        .map((row) => ({
          id: row.id,
          family_name: row.family_name,
          area: row.area,
          status: row.status,
          ...(staff === "coordinator" ? { phone: row.phone ?? null } : {}),
        }));
      readRows(request, response, url.searchParams, rows);
      return true;
    }
    if (url.pathname === "/rest/v1/duplicate_review_details" && staff === "coordinator") {
      const rows = [...reviews.values()].filter(
        (row) =>
          !url.searchParams.get("review_status") ||
          row.review_status === url.searchParams.get("review_status").replace(/^eq\./, ""),
      );
      readRows(request, response, url.searchParams, rows);
      return true;
    }
    const handlers = {
      "/functions/v1/register-beneficiary": registration,
      "/functions/v1/change-beneficiary-status": lifecycle,
      "/functions/v1/manage-distribution-round": management,
    };
    if (url.pathname === "/functions/v1/review-duplicate") {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const input = JSON.parse(Buffer.concat(chunks).toString());
      const row = reviews.get(input.review_id);
      if (staff !== "coordinator" || !row) {
        response.writeHead(staff ? 403 : 401);
        response.end(JSON.stringify({ success: false, error: "Access denied" }));
        return true;
      }
      if (row.review_status !== "pending") {
        response.writeHead(409);
        response.end(JSON.stringify({ success: false, error: "Review already resolved" }));
        return true;
      }
      const household = households.get(row.beneficiary_id),
        previous = household.status;
      row.review_status = input.decision;
      row.reviewed_at = new Date().toISOString();
      row.reviewed_by_name = "Synthetic Coordinator";
      if (input.decision === "confirmed") household.status = "duplicate";
      response.end(
        JSON.stringify({
          success: true,
          data: {
            review_id: row.review_id,
            status: input.decision,
            reviewed_at: row.reviewed_at,
            beneficiary_id: household.id,
            beneficiary_status: household.status,
            previous_beneficiary_status: previous,
            matched_beneficiary_id: row.matched_beneficiary_id,
            matched_status: households.get(row.matched_beneficiary_id).status,
          },
        }),
      );
      return true;
    }
    const handler = handlers[url.pathname];
    if (!handler) return false;
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const result = await handler(
      new Request(url, {
        method: request.method,
        headers: request.headers,
        ...(["GET", "HEAD"].includes(request.method) ? {} : { body: Buffer.concat(chunks) }),
      }),
    );
    for (const [name, value] of result.headers) response.setHeader(name, value);
    response.writeHead(result.status);
    response.end(await result.text());
    return true;
  };
}
