#!/usr/bin/env node
// Actual HTTP read probes, never mocks or fixture writes. See the AID-190 runbook.
// Tokens/keys stay in environment variables and are never included in evidence.
import { execFileSync } from "node:child_process";

function requireValue(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}; no requests sent.`);
  return value;
}
function check(condition, label) {
  if (!condition) throw new Error(label);
}
function exactKeys(value, keys) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...keys].sort().join(",")
  );
}

async function main() {
  check(
    requireValue("AID190_HTTP_TARGET") === "isolated-synthetic-only",
    "Target must be an approved isolated synthetic project; no requests sent.",
  );
  const url = new URL(requireValue("AID190_SUPABASE_URL"));
  const expectedHost = requireValue("AID190_EXPECTED_HOST");
  check(
    url.host === expectedHost &&
      url.username === "" &&
      url.password === "" &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))),
    "Project URL does not match the approved host; no requests sent.",
  );
  const key = requireValue("AID190_PUBLIC_KEY");
  const tokens = {
    coordinator: requireValue("AID190_COORDINATOR_TOKEN"),
    volunteer: requireValue("AID190_VOLUNTEER_TOKEN"),
    noProfile: requireValue("AID190_NO_PROFILE_TOKEN"),
    expired: requireValue("AID190_EXPIRED_TOKEN"),
    invalid: "aid190-invalid-token",
    guest: "",
  };
  const fixtures = JSON.parse(requireValue("AID190_REPORT_FIXTURES"));
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const expected = {
    normal: [10, 6, 4],
    zero: [10, 0, 10],
    empty: [0, 0, 0],
    allCompleted: [10, 10, 0],
    ineligible: [10, 6, 3],
  };
  for (const [label, stats] of Object.entries(expected)) {
    check(
      uuid.test(fixtures[label]?.id) &&
        ["planned", "active", "completed", "cancelled"].includes(fixtures[label]?.status) &&
        fixtures[label]?.stats?.join(",") === stats.join(","),
      `Invalid synthetic fixture configuration: ${label}; no requests sent.`,
    );
  }
  const allowedOrigin = requireValue("AID190_ALLOWED_ORIGIN");
  check(
    new URL(allowedOrigin).origin === allowedOrigin,
    "Invalid allowed origin; no requests sent.",
  );
  const unknown = "a1909999-0000-4000-8000-000000000099";
  let revision;
  let dirty;
  try {
    revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    dirty = Boolean(execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim());
  } catch {
    throw new Error("Run from the repository checkout; no requests sent.");
  }
  console.log(
    JSON.stringify({
      revision,
      dirty,
      host: url.host,
      method: "actual HTTP",
      fixtureWrites: false,
    }),
  );
  let passed = 0;
  let failed = 0;
  async function probe(label, query, role, status, code, options = {}) {
    try {
      const response = await fetch(new URL(`/functions/v1/round-report?${query}`, url), {
        method: options.method ?? "GET",
        headers: {
          apikey: key,
          ...(tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}),
          ...options.headers,
        },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      // Never output raw gateway/database responses or echoed credentials/PII.
      const body = await response.json().catch(() => null);
      const applicationEnvelope =
        body?.success === false && exactKeys(body?.error, ["code", "message"]);
      const evidence = {
        label,
        status: response.status,
        cacheControl: response.headers.get("cache-control"),
        envelope: applicationEnvelope
          ? "application-error"
          : body?.success === true
            ? "success"
            : "gateway-or-other",
      };
      console.log(JSON.stringify(evidence));
      check(response.status === status, "Unexpected HTTP status");
      check(response.headers.get("cache-control") === "no-store", "Missing no-store");
      if (code) {
        check(
          exactKeys(body, ["success", "error"]) && applicationEnvelope && body.error.code === code,
          "Unexpected error envelope/code",
        );
      } else if (status === 200) {
        const fixture = options.fixture;
        check(
          exactKeys(body, ["success", "data"]) && body.success === true,
          "Invalid success envelope",
        );
        check(exactKeys(body.data, ["round", "stats"]), "Unexpected report fields");
        check(
          exactKeys(body.data.round, ["id", "name", "distribution_date", "status"]),
          "Unexpected metadata fields",
        );
        check(
          exactKeys(body.data.stats, ["assigned", "completed", "pending"]),
          "Unexpected statistics fields",
        );
        const { round, stats } = body.data;
        check(
          round.id === fixture.id && round.status === fixture.status,
          "Round identity/status mismatch",
        );
        check(
          typeof round.name === "string" && round.name.startsWith("AID190 Synthetic"),
          "Round is not an AID190 synthetic fixture",
        );
        check(/^\d{4}-\d{2}-\d{2}$/.test(round.distribution_date), "Invalid stored date");
        const counts = [stats.assigned, stats.completed, stats.pending];
        check(
          counts.every((n) => Number.isSafeInteger(n) && n >= 0),
          "Unsafe count",
        );
        check(counts.join(",") === fixture.stats.join(","), "Unexpected persisted totals");
        console.log(JSON.stringify({ label, round_id: round.id, stats }));
      }
      if (options.method === "OPTIONS") {
        check(body === null, "Preflight returned a body");
        check(
          response.headers.get("access-control-allow-origin") === allowedOrigin,
          "Missing allowed-origin header",
        );
        check(
          response.headers.get("access-control-allow-methods") === "GET, OPTIONS",
          "Unexpected preflight methods",
        );
      }
      if (status === 405)
        check(response.headers.get("allow") === "GET, OPTIONS", "Missing Allow header");
      if (options.disallowedOrigin)
        check(!response.headers.has("access-control-allow-origin"), "Disallowed origin accepted");
      passed++;
    } catch {
      failed++;
      console.log(
        JSON.stringify({
          label,
          result: "FAIL",
          reason:
            "HTTP, header, or sanitized contract assertion failed; inspect the environment privately.",
        }),
      );
    }
  }
  for (const [label, fixture] of Object.entries(fixtures)) {
    if (Object.hasOwn(expected, label)) {
      await probe(label, `round_id=${fixture.id}`, "coordinator", 200, null, { fixture });
    }
  }
  const normalQuery = `round_id=${fixtures.normal.id}`;
  for (const [label, query] of [
    ["missing", ""],
    ["empty input", "round_id="],
    ["malformed", "round_id=bad"],
    ["padded", `round_id=%20${fixtures.normal.id}`],
    ["duplicate parameter", `${normalQuery}&${normalQuery}`],
    ["client counts", `${normalQuery}&assigned=999`],
    ["client role", `${normalQuery}&role=coordinator`],
    ["client actor", `${normalQuery}&actor=${unknown}`],
    ["unknown parameter", `${normalQuery}&unexpected=1`],
  ])
    await probe(label, query, "coordinator", 400, "INVALID_INPUT");
  await probe("unknown round", `round_id=${unknown}`, "coordinator", 404, "ROUND_NOT_FOUND");
  for (const role of ["volunteer", "noProfile", "guest", "invalid", "expired"]) {
    for (const query of [normalQuery, `round_id=${unknown}`, "round_id=bad"]) {
      await probe(
        `${role} authorization before input/existence`,
        query,
        role,
        ["volunteer", "noProfile"].includes(role) ? 403 : 401,
        ["volunteer", "noProfile"].includes(role) ? "FORBIDDEN" : "SIGN_IN_REQUIRED",
      );
    }
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    await probe(`unsupported ${method}`, normalQuery, "coordinator", 405, "METHOD_NOT_ALLOWED", {
      method,
    });
  }
  await probe("allowed preflight", normalQuery, "guest", 204, null, {
    method: "OPTIONS",
    headers: {
      Origin: allowedOrigin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization,apikey",
    },
  });
  await probe("disallowed origin", normalQuery, "coordinator", 403, "FORBIDDEN", {
    headers: { Origin: "https://aid190-disallowed.invalid" },
    disallowedOrigin: true,
  });
  await probe("repeat fresh report", normalQuery, "coordinator", 200, null, {
    fixture: fixtures.normal,
  });
  console.log(
    JSON.stringify({
      passed,
      failed,
      limitation:
        "Reads only; correlate with independent SQL records. No pickup refresh, gateway fault injection, or concurrency proof.",
    }),
  );
  process.exitCode = failed ? 1 : 0;
}

main().catch(() => {
  // Configuration/transport exceptions may contain secrets: never print the error.
  console.error(
    "AID-190 HTTP probe stopped: missing/invalid isolated-project configuration. See docs/AID-190-reporting-verification.md. No acceptance result.",
  );
  process.exitCode = 1;
});
