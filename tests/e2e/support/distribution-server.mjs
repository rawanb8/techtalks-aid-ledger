// A loopback-only Auth/PostgREST fixture for the distribution UI tests.
// It replaces the upstream service, not the application's auth or permission checks.
import { createServer } from "node:http";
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
// Test-only control: allow proxy authentication, then hold page authentication
// so the real Next.js loading shell can stream before the page completes.
let authRequests = 0;
let releaseAuth;
let authGate;
const fixture = createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "http://localhost:3100");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  );
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  const url = new URL(request.url, "http://127.0.0.1");
  const path = url.pathname;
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
