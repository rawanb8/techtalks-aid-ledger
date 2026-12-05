// A loopback-only Auth/PostgREST/Edge Function fixture for the distribution UI tests.
// It replaces the upstream service, not the application's auth or permission checks.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";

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
const storedId = (group, number) =>
  `${group}0000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const rounds = [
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
const assignments = Array.from({ length: 27 }, (_, index) => ({
  id: storedId(5, index + 1),
  round_id: rounds[0].id,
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
  const createdRounds = Array.from(createReceipts.values(), ({ round }) => round);
  return [...rounds, ...createdRounds]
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

async function createRound(request, response, staff) {
  const reject = (status, code, message, headers) =>
    json(response, status, { success: false, error: { code, message } }, headers);
  if (!staff) return reject(401, "SIGN_IN_REQUIRED", "Sign in to continue.");
  if (staff.role !== "coordinator") return reject(403, "FORBIDDEN", "Coordinator access required.");

  let payload;
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return reject(400, "INVALID_INPUT", "Invalid request body.");
  }
  const key = request.headers["idempotency-key"];
  if (
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key ?? "") ||
    typeof payload?.name !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(payload.distribution_date) ||
    !Array.isArray(payload.beneficiary_ids) ||
    payload.beneficiary_ids.length !== 0 ||
    payload.name === "Rejected protected plan"
  ) {
    return reject(400, "INVALID_INPUT", "The round details were rejected.");
  }

  const receiptKey = `${staff.user.id}:${key}`;
  const existing = createReceipts.get(receiptKey);
  if (existing) {
    if (
      existing.round.name !== payload.name ||
      existing.round.distribution_date !== payload.distribution_date
    ) {
      return reject(409, "IDEMPOTENCY_KEY_REUSED", "This key belongs to a different request.");
    }
    if (existing.rejectNextReplay) {
      existing.rejectNextReplay = false;
      return reject(429, "RATE_LIMITED", "Retry later.", { "Retry-After": "0" });
    }
    const { round } = existing;
    return json(response, 200, { success: true, data: createReceipt(round, true) });
  }

  const round = {
    id: randomUUID(),
    name: payload.name,
    distribution_date: payload.distribution_date,
    status: "planned",
  };
  const recover = payload.name === "Recover protected plan";
  createReceipts.set(receiptKey, { round, rejectNextReplay: recover });
  // The fixture commits first, then withholds confirmation to exercise recovery.
  if (recover) return reject(503, "SERVICE_UNAVAILABLE", "Creation could not be confirmed.");
  return json(response, 201, { success: true, data: createReceipt(round, false) });
}

function createReceipt(round, replayed) {
  return {
    round,
    added_count: 0,
    already_assigned_count: 0,
    rejected_count: 0,
    assignments: [],
    stats: { assigned: 0, completed: 0, pending: 0 },
    replayed,
  };
}

const fixture = createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "http://localhost:3100");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "authorization, apikey, content-type, x-client-info, x-supabase-api-version, idempotency-key, accept-profile, prefer, x-retry-count",
  );
  response.setHeader("Access-Control-Expose-Headers", "Retry-After, Content-Range");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  const url = new URL(request.url, "http://127.0.0.1");
  const path = url.pathname;
  if (path === "/__test__/reset-creation" && request.method === "POST") {
    createReceipts.clear();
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
  if (path === "/auth/v1/token")
    response.end(
      JSON.stringify(url.searchParams.get("role") === "volunteer" ? volunteerSession : session),
    );
  else if (path === "/auth/v1/user" && staff) response.end(JSON.stringify(staff.user));
  else if (path === "/auth/v1/logout" && staff) response.end("{}");
  else if (path === "/rest/v1/users" && staff)
    response.end(JSON.stringify({ id: staff.user.id, full_name: staff.name, role: staff.role }));
  else if (
    path === "/rest/v1/distribution_rounds" &&
    request.method === "GET" &&
    staff?.role === "coordinator"
  )
    readRows(request, response, url.searchParams, filterRounds(url.searchParams));
  else if (
    path === "/rest/v1/round_beneficiaries" &&
    (request.method === "GET" || request.method === "HEAD") &&
    staff?.role === "coordinator"
  ) {
    const onlyCompleted = url.searchParams.get("select") === "id,pickup:pickups!inner(id)";
    const rows = assignments.filter(
      (assignment) =>
        url.searchParams.get("round_id") === `eq.${assignment.round_id}` &&
        (!onlyCompleted || assignment.pickup !== null),
    );
    readRows(request, response, url.searchParams, rows);
  } else if (path === "/functions/v1/create-distribution" && request.method === "POST")
    await createRound(request, response, staff);
  else {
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
