// A loopback-only Auth/PostgREST/Edge Function fixture for the distribution UI tests.
// It replaces the upstream service, not the application's auth or permission checks.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createWebsiteAuditFixture } from "./website-audit-fixture.mjs";
import { createDistributionHandler } from "../../../supabase/functions/create-distribution/handler.ts";
import { createAssignmentHandler } from "../../../supabase/functions/manage-round-assignment/handler.ts";
import { createRoundReportHandler } from "../../../supabase/functions/round-report/handler.ts";
import { createRoundManagementHandler } from "../../../supabase/functions/manage-distribution-round/handler.ts";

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
const createReceipts = new Map();
let authRequests = 0;
let authGate;
let releaseAuth;
// Synthetic persistence exercises the actual HTTP handler, never a hosted database.
const rounds = new Map();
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
  return {
    assigned: rows.length,
    completed,
    pending: rows.filter(
      (row) => !pickups.has(row.id) && households.get(row.beneficiary_id)?.status === "active",
    ).length,
  };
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
    if (args.p_name === "Rejected protected plan" || args.p_beneficiary_ids.length !== 0)
      return { data: null, error: { code: "AL400" } };
    const key = `${args.p_actor}:${args.p_idempotency_key}`;
    const payload = JSON.stringify([args.p_name, args.p_distribution_date, args.p_beneficiary_ids]);
    const previous = createReceipts.get(key);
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
    createReceipts.set(key, { payload, data });
    return { data, error: null };
  },
});
const storedId = (group, number) =>
  `${group}0000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const storedRounds = [
  {
    id: storedId(4, 1),
    name: "Stored coastal relief",
    distribution_date: "2026-12-31",
    status: "active",
  },
  ...Array.from({ length: 16 }, (_, index) => ({
    id: storedId(4, index + 2),
    name: `Stored supply round ${String(index + 1).padStart(2, "0")}`,
    distribution_date: `2026-12-${String(20 - index).padStart(2, "0")}`,
    status: "planned",
  })),
];
const storedAssignments = Array.from({ length: 27 }, (_, index) => ({
  id: storedId(5, index + 1),
  round_id: storedRounds[0].id,
  beneficiary_id: storedId(6, index + 1),
  assigned_at: "2026-12-01T10:00:00Z",
  beneficiary: {
    id: storedId(6, index + 1),
    family_name: `Stored household ${String(index + 1).padStart(2, "0")}`,
    area: "Coastal district",
    status: "active",
  },
  pickup:
    index === 0 || index === 26
      ? { id: storedId(7, index + 1), picked_up_at: "2026-12-01T12:00:00Z" }
      : null,
}));

function json(response, status, body, headers) {
  response.writeHead(status, headers);
  response.end(JSON.stringify(body));
}

function readRows(request, response, params, rows) {
  if (request.method === "HEAD") {
    response.writeHead(200, { "Content-Range": `*/${rows.length}` });
    response.end();
    return;
  }
  const offset = Number(params.get("offset") ?? 0);
  const limit = Number(params.get("limit") ?? rows.length);
  const page = rows.slice(offset, offset + limit);
  const range = page.length ? `${offset}-${offset + page.length - 1}` : "*";
  json(response, 200, page, { "Content-Range": `${range}/${rows.length}` });
}

function filterRounds(params) {
  const id = params.get("id")?.replace(/^eq\./, "");
  const status = params.get("status")?.replace(/^eq\./, "");
  const name = params
    .get("name")
    ?.replace(/^imatch\./, "")
    .replace(/\\(.)/g, "$1")
    .toLowerCase();
  const [field, direction] = (params.get("order") ?? "id.asc").split(",")[0].split(".");
  return [...rounds.values()]
    .filter(
      (round) =>
        (!id || round.id === id) &&
        (!status || round.status === status) &&
        (!name || round.name.toLowerCase().includes(name)),
    )
    .sort((first, second) => {
      const comparison = first[field].localeCompare(second[field]);
      return (direction === "desc" ? -comparison : comparison) || first.id.localeCompare(second.id);
    });
}

const assignmentHouseholds = [...households.values()];
function resetCreationFixture() {
  createReceipts.clear();
  rounds.clear();
  memberships.clear();
  pickups.clear();
  households.clear();
  for (const household of assignmentHouseholds) households.set(household.id, { ...household });
  for (const round of storedRounds) rounds.set(round.id, { ...round });
  for (const row of storedAssignments) {
    households.set(row.beneficiary_id, {
      ...row.beneficiary,
      created_at: row.assigned_at,
      pendingDuplicateReview: false,
    });
    roundMembers(row.round_id).set(row.beneficiary_id, {
      id: row.id,
      round_id: row.round_id,
      beneficiary_id: row.beneficiary_id,
      assigned_at: row.assigned_at,
    });
    if (row.pickup) pickups.set(row.id, { ...row.pickup });
  }
}
resetCreationFixture();
const serveWebsiteAudit =
  process.env.AIDLEDGER_WEBSITE_AUDIT_FIXTURE === "1"
    ? createWebsiteAuditFixture({
        user,
        volunteerUser,
        token,
        volunteerToken,
        households,
        rounds,
        readRows,
        filterRounds,
      })
    : null;

async function serveDistributionWrite(request, response, url) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const handler = url.pathname.endsWith("manage-round-assignment") ? assignRound : createRound;
  const result = await handler(
    new Request(url, {
      method: request.method,
      headers: request.headers,
      ...(["GET", "HEAD"].includes(request.method) ? {} : { body: Buffer.concat(chunks) }),
    }),
  );
  for (const [name, value] of result.headers) response.setHeader(name, value);
  response.setHeader("Access-Control-Expose-Headers", "Retry-After, Content-Range");
  const body = await result.text();
  if (handler === createRound && (result.status === 200 || result.status === 201)) {
    const envelope = JSON.parse(body);
    if (envelope.data.round.name === "Recover protected plan") {
      const receipt = createReceipts.get(user.id + ":" + request.headers["idempotency-key"]);
      // Commit through the real handler, then simulate a lost response and rejected retry.
      if (result.status === 201) {
        receipt.rejectNextReplay = true;
        return json(response, 503, {
          success: false,
          error: { code: "SERVICE_UNAVAILABLE", message: "Creation could not be confirmed." },
        });
      }
      if (receipt.rejectNextReplay) {
        receipt.rejectNextReplay = false;
        return json(
          response,
          429,
          { success: false, error: { code: "RATE_LIMITED", message: "Retry later." } },
          { "Retry-After": "0" },
        );
      }
    }
  }
  response.writeHead(result.status);
  response.end(body);
}

const performanceRequests = new Map();
const fixture = createServer(async (request, response) => {
  if (process.env.AIDLEDGER_PERFORMANCE_TEST === "1") {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    if (path === "/__test__/performance") {
      if (request.method === "POST") performanceRequests.clear();
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(Object.fromEntries(performanceRequests)));
      return;
    }
    if (request.method !== "OPTIONS" && !path.startsWith("/__test__/")) {
      const key = `${request.method} ${path}`;
      performanceRequests.set(key, (performanceRequests.get(key) ?? 0) + 1);
      const delay = Number(process.env.AIDLEDGER_PERFORMANCE_DELAY_MS ?? 0);
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  response.setHeader("Access-Control-Allow-Origin", "http://localhost:3100");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "authorization, apikey, content-type, x-client-info, x-supabase-api-version, idempotency-key, prefer, range, range-unit, accept-profile, content-profile, x-retry-count",
  );
  response.setHeader("Access-Control-Expose-Headers", "Retry-After, Content-Range");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, DELETE, OPTIONS");
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  const url = new URL(request.url, "http://127.0.0.1");
  const path = url.pathname;
  if (serveWebsiteAudit && (await serveWebsiteAudit(request, response, url))) return;
  if (path === "/functions/v1/manage-distribution-round") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const result = await createRoundManagementHandler({
      allowedOrigins: ["http://localhost:3100"],
      verifyUser: async (value) => ({
        data: { user: value === token ? user : value === volunteerToken ? volunteerUser : null },
        error: null,
      }),
      findStaff: async (id) => ({
        data: { role: id === user.id ? "coordinator" : "volunteer" },
        error: null,
      }),
      transition: async ({ p_round_id, p_status }) => {
        const round = rounds.get(p_round_id);
        if (!round) return { data: null, error: { code: "AL404" } };
        if (round.status !== "planned" || p_status !== "active")
          return {
            data: null,
            error: { code: "AL409", details: '{"reason":"transition_not_allowed"}' },
          };
        round.status = p_status;
        return { data: { round }, error: null };
      },
      item: async () => ({ data: null, error: { code: "AL400" } }),
    })(
      new Request(url, {
        method: request.method,
        headers: request.headers,
        body: Buffer.concat(chunks),
      }),
    );
    for (const [name, value] of result.headers) response.setHeader(name, value);
    response.writeHead(result.status);
    response.end(await result.text());
    return;
  }
  if (path === "/functions/v1/round-report") {
    const result = await createRoundReportHandler({
      allowedOrigins: ["http://localhost:3100"],
      verifyUser: async (value) => ({
        data: { user: value === token ? user : value === volunteerToken ? volunteerUser : null },
        error: null,
      }),
      findStaff: async (id) => ({
        data: { role: id === user.id ? "coordinator" : "volunteer" },
        error: null,
      }),
      report: async ({ p_round_id }) => ({
        data: rounds.has(p_round_id)
          ? { round: rounds.get(p_round_id), stats: stats(p_round_id) }
          : null,
        error: rounds.has(p_round_id) ? null : { code: "AL404" },
      }),
    })(new Request(url, { method: request.method, headers: request.headers }));
    for (const [name, value] of result.headers) response.setHeader(name, value);
    response.writeHead(result.status);
    response.end(await result.text());
    return;
  }
  if (
    ["/functions/v1/create-distribution", "/functions/v1/manage-round-assignment"].includes(path)
  ) {
    await serveDistributionWrite(request, response, url);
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
      distribution_date:
        process.env.AIDLEDGER_PERFORMANCE_TEST === "1" ? "2027-01-01" : "2026-12-10",
      status: options.status ?? "active",
    };
    rounds.set(round.id, round);
    const assignedCount = options.workflow ? 10 : 9;
    for (let n = 1; n <= assignedCount; n++) {
      const row = {
        id: randomUUID(),
        round_id: round.id,
        beneficiary_id: householdId(n),
        assigned_at: "2026-12-01T10:00:00Z",
      };
      roundMembers(round.id).set(row.beneficiary_id, row);
      if ((options.workflow && n <= (options.zeroPickups ? 0 : 6)) || (n === 1 && options.pickup))
        pickups.set(row.id, { id: randomUUID(), picked_up_at: "2026-12-02T10:00:00Z" });
    }
    response.end(JSON.stringify(round));
    return;
  }
  if (
    ["/__test__/inactivate-household", "/__test__/confirm-duplicate"].includes(path) &&
    request.method === "POST"
  ) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { id } = JSON.parse(Buffer.concat(chunks).toString());
    households.set(id, {
      ...households.get(id),
      status: path.endsWith("confirm-duplicate") ? "duplicate" : "inactive",
    });
    response.end("{}");
    return;
  }
  if (path === "/__test__/reset-creation" && request.method === "POST") {
    resetCreationFixture();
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

  if (path === "/auth/v1/user" && authGate && ++authRequests === 2) {
    await authGate;
  }
  const staff =
    request.headers.authorization === `Bearer ${token}`
      ? { user, role: "coordinator", name: "Demo Coordinator" }
      : request.headers.authorization === `Bearer ${volunteerToken}`
        ? { user: volunteerUser, role: "volunteer", name: "Demo Volunteer" }
        : undefined;
  if (path === "/auth/v1/token") {
    let role = url.searchParams.get("role");
    if (serveWebsiteAudit && !role) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const input = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      role = input.email?.startsWith("volunteer") ? "volunteer" : "coordinator";
    }
    response.end(JSON.stringify(role === "volunteer" ? volunteerSession : session));
  } else if (path === "/auth/v1/user" && staff) response.end(JSON.stringify(staff.user));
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
        areas: [...new Set([...households.values()].map((row) => row.area))].sort(),
      }),
    );
  } else if (
    path === "/rest/v1/round_beneficiaries" &&
    (request.method === "GET" || request.method === "HEAD") &&
    staff?.role === "coordinator"
  ) {
    const roundId = url.searchParams.get("round_id")?.replace(/^eq\./, "");
    let rows = [...roundMembers(roundId).values()];
    if (url.searchParams.get("select")?.includes("!inner"))
      rows = rows.filter((row) => pickups.has(row.id));
    rows = rows.map((row) => {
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
    readRows(request, response, url.searchParams, rows);
  } else if (
    path === "/rest/v1/rpc/distribution_round_stats" &&
    request.method === "POST" &&
    staff?.role === "coordinator"
  ) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { p_round_id } = JSON.parse(Buffer.concat(chunks).toString());
    response.end(JSON.stringify(stats(p_round_id)));
  } else if (
    path === "/rest/v1/distribution_rounds" &&
    (request.method === "GET" || request.method === "HEAD") &&
    staff?.role === "coordinator"
  ) {
    readRows(request, response, url.searchParams, filterRounds(url.searchParams));
  } else if (
    ["/rest/v1/pickups", "/rest/v1/beneficiaries", "/rest/v1/duplicate_review_details"].includes(
      path,
    ) &&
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
const app = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    process.env.AIDLEDGER_PERFORMANCE_TEST === "1" ? "start" : "dev",
    "--port",
    "3100",
  ],
  {
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      // Ephemeral, shared only with this test server's Next process. Never a deployed key.
      ...(process.env.AIDLEDGER_AUTH_HANDOFF_TEST === "1"
        ? { AIDLEDGER_STAFF_HANDOFF_SECRET: randomBytes(32).toString("base64url") }
        : {}),
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54329",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-test-public-key",
      AIDLEDGER_UI_TEST_DIST_DIR:
        process.env.AIDLEDGER_PERFORMANCE_TEST === "1"
          ? (process.env.AIDLEDGER_PERFORMANCE_DIST_DIR ?? ".next/performance-tests")
          : ".next/browser-tests",
      NEXT_FONT_GOOGLE_MOCKED_RESPONSES: fileURLToPath(
        new URL("./google-fonts.cjs", import.meta.url),
      ),
    },
  },
);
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
