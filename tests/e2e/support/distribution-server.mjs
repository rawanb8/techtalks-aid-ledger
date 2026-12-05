// A loopback-only Auth/PostgREST fixture for the distribution UI tests.
// It replaces the upstream service, not the application's auth or permission checks.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createDistributionHandler } from "../../../supabase/functions/create-distribution/handler.ts";
import { createAssignmentHandler } from "../../../supabase/functions/manage-round-assignment/handler.ts";

const user = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "coordinator@example.test",
  app_metadata: { provider: "email" },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 86400, role: "authenticated" })}.fixture-signature`;
const session = {
  access_token: token,
  token_type: "bearer",
  expires_in: 86400,
  expires_at: Math.floor(Date.now() / 1000) + 86400,
  refresh_token: "local-test-refresh",
  user,
};
const volunteerUser = {
  ...user,
  id: "22222222-2222-4222-8222-222222222222",
  email: "volunteer@example.test",
};
const volunteerToken = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: volunteerUser.id, aud: "authenticated", exp: session.expires_at, role: "authenticated" })}.fixture-signature`;
const volunteerSession = {
  ...session,
  access_token: volunteerToken,
  refresh_token: "local-test-volunteer-refresh",
  user: volunteerUser,
};
// Test-only control: allow proxy authentication, then hold page authentication
// so the real Next.js loading shell can stream before the page completes.
let authRequests = 0;
let releaseAuth;
let authGate;
// Synthetic persistence exercises the actual HTTP handler, never a hosted database.
const rounds = new Map();
const receipts = new Map();
const householdId = (n) => `a1290000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const households = new Map(
  Array.from({ length: 35 }, (_, i) => {
    const n = i + 1;
    return [
      householdId(n),
      {
        id: householdId(n),
        family_name: `Assignment household ${String(n).padStart(3, "0")}`,
        area: n === 35 ? "Other area" : "Test area",
        status: n === 30 ? "inactive" : n === 31 ? "duplicate" : "active",
        created_at: "2026-12-01T10:00:00Z",
        pendingDuplicateReview: n === 2 || n === 29,
      },
    ];
  }),
);
const memberships = new Map();
const pickups = new Map();
const roundMembers = (id) => {
  if (!memberships.has(id)) memberships.set(id, new Map());
  return memberships.get(id);
};
const stats = (id) => {
  const rows = [...roundMembers(id).values()],
    completed = rows.filter((row) => pickups.has(row.id)).length;
  return { assigned: rows.length, completed, pending: rows.length - completed };
};
const assignRound = createAssignmentHandler({
  allowedOrigins: ["http://localhost:3100"],
  verifyUser: async (value) => ({
    data: { user: value === token ? user : value === volunteerToken ? volunteerUser : null },
    error: null,
  }),
  findStaff: async (id) => ({
    data: { role: id === user.id ? "coordinator" : "volunteer" },
    error: null,
  }),
  assign: async (args) => {
    const round = rounds.get(args.p_round_id);
    if (!round) return { data: null, error: { code: "AL404" } };
    if (!["planned", "active"].includes(round.status))
      return { data: null, error: { code: "AL409", details: '{"reason":"round_not_assignable"}' } };
    const existing = roundMembers(round.id);
    const rejected = args.p_beneficiary_ids
      .filter((id) => !existing.has(id) && households.get(id)?.status !== "active")
      .map((id) => ({
        beneficiary_id: id,
        reason: households.has(id) ? `household_${households.get(id).status}` : "not_found",
      }));
    if (rejected.length)
      return {
        data: null,
        error: {
          code: "AL409",
          details: JSON.stringify({ reason: "households_not_eligible", rejected }),
        },
      };
    const assignments = [];
    for (const id of args.p_beneficiary_ids)
      if (!existing.has(id)) {
        const row = {
          id: randomUUID(),
          round_id: round.id,
          beneficiary_id: id,
          assigned_at: new Date().toISOString(),
        };
        existing.set(id, row);
        assignments.push(row);
      }
    return {
      data: {
        round,
        assignments,
        added_count: assignments.length,
        already_assigned_count: args.p_beneficiary_ids.length - assignments.length,
        rejected_count: 0,
        stats: stats(round.id),
      },
      error: null,
    };
  },
});
const createRound = createDistributionHandler({
  allowedOrigins: ["http://localhost:3100"],
  verifyUser: async (value) => ({
    data: { user: value === token ? user : value === volunteerToken ? volunteerUser : null },
    error: null,
  }),
  findStaff: async (id) => ({
    data: { role: id === user.id ? "coordinator" : "volunteer" },
    error: null,
  }),
  create: async (args) => {
    const key = `${args.p_actor}:${args.p_idempotency_key}`;
    const payload = JSON.stringify([args.p_name, args.p_distribution_date, args.p_beneficiary_ids]);
    const previous = receipts.get(key);
    if (previous)
      return previous.payload === payload
        ? { data: { ...previous.data, replayed: true }, error: null }
        : { data: null, error: { code: "AL409", details: '{"reason":"idempotency_key_reused"}' } };
    const round = {
      id: randomUUID(),
      name: args.p_name,
      distribution_date: args.p_distribution_date,
      status: "planned",
    };
    const data = {
      round,
      added_count: 0,
      already_assigned_count: 0,
      rejected_count: 0,
      assignments: [],
      stats: { assigned: 0, completed: 0, pending: 0 },
      replayed: false,
    };
    rounds.set(round.id, round);
    receipts.set(key, { payload, data });
    return { data, error: null };
  },
});
const fixture = createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "http://localhost:3100");
  response.setHeader("Access-Control-Expose-Headers", "Content-Range");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "authorization, apikey, content-type, x-client-info, x-supabase-api-version, idempotency-key, prefer, range, range-unit, accept-profile, content-profile, x-retry-count",
  );
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  const url = new URL(request.url, "http://127.0.0.1");
  const path = url.pathname;
  if (
    ["/functions/v1/create-distribution", "/functions/v1/manage-round-assignment"].includes(path)
  ) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const result = await (path.endsWith("manage-round-assignment") ? assignRound : createRound)(
      new Request(url, {
        method: request.method,
        headers: request.headers,
        body: Buffer.concat(chunks),
      }),
    );
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(await result.text());
    return;
  }
  if (path === "/__test__/assignment-round" && request.method === "POST") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const options = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    for (const [id, row] of households)
      households.set(id, {
        ...row,
        status:
          id === householdId(30) ? "inactive" : id === householdId(31) ? "duplicate" : "active",
      });
    const round = {
      id: randomUUID(),
      name: `Assignment synthetic ${randomUUID()}`,
      distribution_date: "2026-12-10",
      status: options.status ?? "active",
    };
    rounds.set(round.id, round);
    for (let n = 1; n <= 9; n++) {
      const row = {
        id: randomUUID(),
        round_id: round.id,
        beneficiary_id: householdId(n),
        assigned_at: "2026-12-01T10:00:00Z",
      };
      roundMembers(round.id).set(row.beneficiary_id, row);
      if (n === 1 && options.pickup)
        pickups.set(row.id, { id: randomUUID(), picked_up_at: "2026-12-02T10:00:00Z" });
    }
    response.end(JSON.stringify(round));
    return;
  }
  if (path === "/__test__/inactivate-household" && request.method === "POST") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { id } = JSON.parse(Buffer.concat(chunks).toString());
    households.set(id, { ...households.get(id), status: "inactive" });
    response.end("{}");
    return;
  }
  if (path === "/__test__/pause-page-auth" && request.method === "POST") {
    authRequests = 0;
    authGate = new Promise((resolve) => {
      releaseAuth = resolve;
    });
    response.end("{}");
    return;
  }
  if (path === "/__test__/resume-page-auth" && request.method === "POST") {
    releaseAuth?.();
    authGate = undefined;
    response.end("{}");
    return;
  }
  if (path === "/auth/v1/user" && authGate && ++authRequests === 2) await authGate;
  const staff =
    request.headers.authorization === `Bearer ${token}`
      ? { user, role: "coordinator", name: "Demo Coordinator" }
      : request.headers.authorization === `Bearer ${volunteerToken}`
        ? { user: volunteerUser, role: "volunteer", name: "Demo Volunteer" }
        : undefined;
  if (path === "/auth/v1/token")
    response.end(
      JSON.stringify(url.searchParams.get("role") === "volunteer" ? volunteerSession : session),
    );
  else if (path === "/auth/v1/user" && staff) response.end(JSON.stringify(staff.user));
  else if (path === "/auth/v1/logout" && staff) response.end("{}");
  else if (path === "/rest/v1/users" && staff)
    response.end(JSON.stringify({ id: staff.user.id, full_name: staff.name, role: staff.role }));
  else if (
    path === "/rest/v1/rpc/distribution_assignment_candidates" &&
    staff?.role === "coordinator"
  ) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { p_round_id, p_query: q = {} } = JSON.parse(Buffer.concat(chunks).toString());
    const round = rounds.get(p_round_id);
    if (!round) {
      response.writeHead(404);
      response.end(JSON.stringify({ code: "AL404" }));
      return;
    }
    const projected = [...households.values()].map((row) => ({
      ...row,
      assignedToRound: roundMembers(round.id).has(row.id),
      eligible:
        row.status === "active" &&
        !roundMembers(round.id).has(row.id) &&
        ["planned", "active"].includes(round.status),
    }));
    let matching = projected.filter(
      (row) =>
        (!q.search ||
          q.search
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .every((word) =>
              `${row.family_name} ${row.id} ${row.area}`.toLowerCase().includes(word),
            )) &&
        (!q.area || row.area === q.area) &&
        (!q.status || q.status === "all" || row.status === q.status) &&
        (!q.eligibility ||
          q.eligibility === "all" ||
          row.eligible === (q.eligibility === "eligible")) &&
        (!q.assignment ||
          q.assignment === "all" ||
          row.assignedToRound === (q.assignment === "assigned")) &&
        (!q.selectedOnly || q.selected_ids.includes(row.id)) &&
        (!q.duplicateReview ||
          q.duplicateReview === "all" ||
          (q.duplicateReview === "confirmed"
            ? row.status === "duplicate"
            : q.duplicateReview === "pending"
              ? row.pendingDuplicateReview && row.status !== "duplicate"
              : !row.pendingDuplicateReview && row.status !== "duplicate")),
    );
    matching.sort(
      (a, b) =>
        (q.sort?.startsWith("area")
          ? a.area.localeCompare(b.area) || a.family_name.localeCompare(b.family_name)
          : a.family_name.localeCompare(b.family_name)) * (q.sort?.endsWith("desc") ? -1 : 1) ||
        a.id.localeCompare(b.id),
    );
    const total = matching.length,
      eligibleTotal = matching.filter((row) => row.eligible).length,
      pageSize = q.pageSize ?? 25,
      pageCount = Math.max(1, Math.ceil(total / pageSize)),
      page = Math.min(q.page ?? 1, pageCount);
    response.end(
      JSON.stringify({
        round,
        stats: stats(round.id),
        items: matching.slice((page - 1) * pageSize, page * pageSize),
        total,
        eligibleTotal,
        pageSize,
        pageCount,
        page,
        areas: ["Other area", "Test area"],
      }),
    );
  } else if (path === "/rest/v1/round_beneficiaries" && staff) {
    const roundId = url.searchParams.get("round_id")?.replace(/^eq\./, "");
    let rows = [...roundMembers(roundId).values()];
    if (url.searchParams.get("select")?.includes("!inner"))
      rows = rows.filter((row) => pickups.has(row.id));
    const total = rows.length;
    const offset = Number(url.searchParams.get("offset") ?? 0),
      limit = Number(url.searchParams.get("limit") ?? 25);
    rows = rows.slice(offset, offset + limit).map((row) => {
      const household = households.get(row.beneficiary_id);
      return {
        ...row,
        beneficiary: {
          id: household.id,
          family_name: household.family_name,
          area: household.area,
          status: household.status,
        },
        pickup: pickups.get(row.id) ?? null,
      };
    });
    response.setHeader(
      "Content-Range",
      rows.length ? `${offset}-${offset + rows.length - 1}/${total}` : `*/${total}`,
    );
    response.end(request.method === "HEAD" ? undefined : JSON.stringify(rows));
  } else if (path === "/rest/v1/distribution_rounds" && staff) {
    let rows = [...rounds.values()];
    const target = url.searchParams.get("id")?.replace(/^eq\./, "");
    if (target) rows = rows.filter((round) => round.id === target);
    const search = url.searchParams
      .get("name")
      ?.replace(/^imatch\./, "")
      .toLowerCase();
    if (search) rows = rows.filter((round) => round.name.toLowerCase().includes(search));
    const status = url.searchParams.get("status")?.replace(/^eq\./, "");
    if (status) rows = rows.filter((round) => round.status === status);
    const total = rows.length;
    rows = rows.slice(
      Number(url.searchParams.get("offset") ?? 0),
      Number(url.searchParams.get("offset") ?? 0) + Number(url.searchParams.get("limit") ?? 15),
    );
    response.setHeader(
      "Content-Range",
      rows.length ? `0-${rows.length - 1}/${total}` : `*/${total}`,
    );
    response.end(
      JSON.stringify(
        request.headers.accept?.includes("vnd.pgrst.object") ? (rows[0] ?? null) : rows,
      ),
    );
  } else if (
    [
      "/rest/v1/round_beneficiaries",
      "/rest/v1/pickups",
      "/rest/v1/beneficiaries",
      "/rest/v1/duplicate_review_details",
    ].includes(path) &&
    staff
  ) {
    response.setHeader("Content-Range", "*/0");
    response.end("[]");
  } else {
    response.writeHead(401);
    response.end(JSON.stringify({ message: "Test session required" }));
  }
});
fixture.listen(54329, "127.0.0.1");
await once(fixture, "listening");
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--port", "3100"], {
  stdio: "inherit",
  windowsHide: true,
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54329",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-test-public-key",
  },
});
function stop() {
  app.kill();
  fixture.close();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
app.on("exit", (code) => {
  fixture.close();
  process.exitCode = code ?? 1;
});
