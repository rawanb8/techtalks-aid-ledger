#!/usr/bin/env node
// AID-137 (S3-09.1): build ONE script that runs every pgTAP suite in the
// Supabase SQL Editor, with no database password. Every suite runs in a
// subtransaction that is always rolled back, so nothing is saved. Results are
// kept in a temporary table and shown as the script's final result.
//
// Usage (PowerShell, from the repo root):
//   node scripts/sql-editor-tests.mjs --out "$env:TEMP\aidledger-db-tests.sql"
//   Get-Content -Raw -Encoding UTF8 "$env:TEMP\aidledger-db-tests.sql" | Set-Clipboard
// then paste into Supabase > SQL Editor > New query > Run.
// See docs/test-environment.md.

import { execSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TESTS_DIR = join("supabase", "tests");
const OUTER_TAG = "$aidledger_sql_editor_tests$";

// ------------------------------------------------------------ SQL splitting
// Top-level statements, respecting comments, '...' strings and $tag$ quotes.
function splitSql(sql) {
  const statements = [];
  let current = "";
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1];
    let end = -1;
    if (c === "-" && next === "-") {
      end = sql.indexOf("\n", i);
      end = end === -1 ? sql.length : end;
    } else if (c === "/" && next === "*") {
      end = sql.indexOf("*/", i + 2);
      end = end === -1 ? sql.length : end + 2;
    } else if (c === "'") {
      end = i + 1;
      while (end < sql.length && !(sql[end] === "'" && sql[end + 1] !== "'")) end += sql[end] === "'" ? 2 : 1;
      end += 1;
    } else if (c === "$") {
      const tag = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/)?.[0];
      if (tag) {
        end = sql.indexOf(tag, i + tag.length);
        end = end === -1 ? sql.length : end + tag.length;
      }
    }
    if (end !== -1) {
      current += sql.slice(i, end);
      i = end;
    } else if (c === ";") {
      if (current.trim()) statements.push(current.trim());
      current = "";
      i += 1;
    } else {
      current += c;
      i += 1;
    }
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

const withoutComments = (s) =>
  s
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim();

// ------------------------------------------------------------ conversion
// pgTAP assertions are SELECTs returning one text column: their output is
// collected into v_lines. Everything else runs as written.
function convertSuite(file, text) {
  const body = [];
  for (const statement of splitSql(text.replace(/\r/g, ""))) {
    const plain = withoutComments(statement);
    const keyword = plain.split(/\s+/)[0].toUpperCase();
    if (keyword === "BEGIN" || keyword === "ROLLBACK") continue; // the runner owns the transaction
    if (["COMMIT", "END", "ABORT", "START", "SAVEPOINT", "RELEASE", "PREPARE", "EXECUTE", "DO"].includes(keyword)) {
      throw new Error(`${file}: unsupported top-level statement "${keyword}"`);
    }
    if (statement.includes(OUTER_TAG)) throw new Error(`${file}: uses the reserved tag ${OUTER_TAG}`);
    if (keyword === "SELECT") {
      body.push(
        `FOR v_line IN SELECT q.c::text FROM (\n${statement}\n) AS q(c) LOOP\n` +
          `    v_lines := v_lines || string_to_array(v_line, E'\\n');\nEND LOOP;`,
      );
    } else {
      body.push(`${statement};`);
    }
  }
  return body.join("\n");
}

function indent(text, spaces) {
  const pad = " ".repeat(spaces);
  return text
    .split("\n")
    .map((line) => (line ? pad + line : line))
    .join("\n");
}

function git(command) {
  try {
    return execSync(`git ${command}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
}

// ------------------------------------------------------------ build
const suites = readdirSync(TESTS_DIR)
  .filter((f) => f.endsWith(".test.sql"))
  .sort();
const commit = git("rev-parse --short HEAD");
const dirty = git("status --porcelain -- supabase") ? " (with uncommitted supabase/ changes)" : "";
const source = `commit ${commit}${dirty}`;

const blocks = suites.map((file) => {
  const converted = convertSuite(file, readFileSync(join(TESTS_DIR, file), "utf8"));
  return `
    -- ===================================================== ${file}
    v_lines := '{}';
    BEGIN
        -- pgTAP is created inside this subtransaction and rolled back with it.
        IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
                       WHERE n.nspname = 'extensions' AND p.proname = 'plan') THEN
            CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
        END IF;
        PERFORM set_config('search_path', 'public, extensions', true);
        PERFORM set_config('lock_timeout', '5s', true);
        -- The suites expect empty tables: existing rows are removed for this
        -- subtransaction only (other sessions still see them) and restored below.
        -- Audit tables added later reference households and staff: clear them first.
        IF to_regclass('private.beneficiary_status_events') IS NOT NULL THEN
            EXECUTE 'DELETE FROM private.beneficiary_status_events';
        END IF;
        DELETE FROM public.pickups;
        DELETE FROM public.round_beneficiaries;
        DELETE FROM public.round_items;
        DELETE FROM public.distribution_rounds;
        DELETE FROM public.duplicate_reviews;
        DELETE FROM public.beneficiaries;
        DELETE FROM public.users;

${indent(converted, 8)}

        RAISE EXCEPTION 'rolling back' USING ERRCODE = 'ALRBK';
    EXCEPTION
        WHEN SQLSTATE 'ALRBK' THEN NULL;
        WHEN OTHERS THEN v_lines := v_lines || ('error: ' || SQLERRM);
    END;
    INSERT INTO aidledger_test_output (suite, line)
    SELECT '${file}', l FROM unnest(v_lines) WITH ORDINALITY AS t(l, n) ORDER BY n;`;
});

const script = `-- AidLedger database tests for the Supabase SQL Editor (generated from ${source}).
-- Paste everything and click Run. Every suite runs in a subtransaction that is
-- rolled back, so no data is saved. Built by scripts/sql-editor-tests.mjs; do not edit.

DROP TABLE IF EXISTS pg_temp.aidledger_test_output;
CREATE TEMP TABLE aidledger_test_output (id serial, suite text, line text);

DO ${OUTER_TAG}
#variable_conflict use_column
DECLARE
    v_line text;
    v_lines text[];
BEGIN
${blocks.join("\n")}
END
${OUTER_TAG};

WITH summary AS (
    SELECT suite,
           max(substring(line FROM '^1\\.\\.(\\d+)$')::int) AS planned,
           count(*) FILTER (WHERE line ~ '^ok \\d') AS passed,
           count(*) FILTER (WHERE line ~ '^not ok \\d' OR line LIKE 'error: %') AS failed,
           min(id) AS first_id
    FROM aidledger_test_output GROUP BY suite
), rows AS (
    SELECT first_id AS sort_id, 0 AS sub, suite,
           CASE WHEN failed = 0 AND passed = planned THEN 'PASS' ELSE 'FAIL' END AS result,
           passed || ' of ' || COALESCE(planned::text, '?') || ' passed' AS details
    FROM summary
    UNION ALL
    SELECT o.id, 1, o.suite, '', o.line
    FROM aidledger_test_output o
    WHERE o.line ~ '^not ok' OR o.line LIKE 'error: %' OR o.line ~ '^# (Detected|Missed|Failed|Looks)'
    UNION ALL
    SELECT 2147483647, 2, 'TOTAL',
           CASE WHEN bool_and(failed = 0 AND passed = planned) THEN 'PASS: all suites passed' ELSE 'FAIL: see rows above' END,
           sum(passed) || ' checks passed; ${source}; rolled back, nothing saved'
    FROM summary
)
SELECT suite, result, details FROM rows ORDER BY sort_id, sub;
`;

const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : null;
if (out) {
  writeFileSync(out, script);
  console.error(`Saved to ${out}`);
} else {
  process.stdout.write(script);
}
