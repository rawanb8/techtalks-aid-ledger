// Disposable local database only. Requires the recovery and cancellation migrations.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const database = process.env.AID220_LOCAL_DATABASE;
const binary = process.env.AID220_PSQL ?? "psql";
if (!database?.startsWith("aidledger_s5_"))
  throw new Error("Use a disposable aidledger_s5_ database");
const children = new Set();
function connection(application) {
  const process = spawn(
    binary,
    [
      "-X",
      "-qAt",
      "-h",
      "127.0.0.1",
      "-p",
      "15483",
      "-U",
      "postgres",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "--set",
      "VERBOSITY=sqlstate",
    ],
    {
      windowsHide: true,
      env: { ...globalThis.process.env, PGAPPNAME: application },
    },
  );
  children.add(process);
  let output = "",
    errors = "";
  process.stdout.on("data", (data) => {
    output += data;
  });
  process.stderr.on("data", (data) => {
    errors += data;
  });
  const done = new Promise((resolve) =>
    process.on("close", (code) => {
      children.delete(process);
      resolve({ code, output, errors });
    }),
  );
  return { process, done, output: () => output };
}
async function query(sql, application = "aid220_s5_observer") {
  const client = connection(application);
  client.process.stdin.end(sql);
  const result = await client.done;
  if (result.code !== 0)
    throw new Error(
      "Local SQL operation failed " + (result.errors.match(/ERROR:\s+(\w{5})/)?.[1] ?? ""),
    );
  return result.output.trim();
}
async function until(predicate) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Expected independent-session lock contention was not observed");
}
const actor = randomUUID();
const register = (key) =>
  `SELECT public.register_beneficiary_keyed('Synthetic Cancellation Household',NULL,'Test area','${actor}','${key}');`;
const cancel = (key) => `SELECT public.cancel_registration_request('${actor}','${key}');`;
async function race(firstSql, secondSql, rollback = false) {
  const first = connection("aid220_s5_holder");
  first.process.stdin.write("BEGIN;\n" + firstSql + "\nSELECT 'HELD';\n");
  await until(() => first.output().includes("HELD"));
  const second = connection("aid220_s5_waiter");
  second.process.stdin.end(secondSql);
  await until(
    async () =>
      (await query(
        "SELECT count(*) FROM pg_stat_activity WHERE application_name='aid220_s5_waiter' AND wait_event_type='Lock';",
      )) === "1",
  );
  first.process.stdin.end(rollback ? "ROLLBACK;\n" : "COMMIT;\n");
  const winner = await first.done;
  assert.equal(winner.code, 0);
  return {
    winner: JSON.parse(winner.output.split("\n").find((line) => line.startsWith("{"))),
    loser: await second.done,
  };
}
try {
  await query(
    `INSERT INTO auth.users(id,email) VALUES ('${actor}','s5-${actor}@example.test'); INSERT INTO public.users(id,full_name,role) VALUES ('${actor}','Synthetic Cancellation Operator','coordinator');`,
  );
  const cancelledKey = randomUUID();
  const cancelled = await race(cancel(cancelledKey), register(cancelledKey));
  assert.equal(cancelled.winner.status, "cancelled");
  assert.notEqual(cancelled.loser.code, 0);
  assert.match(cancelled.loser.errors, /AL410/);
  assert.equal(
    await query(`SELECT count(*) FROM public.beneficiaries WHERE registered_by='${actor}';`),
    "0",
  );
  assert.deepEqual(JSON.parse(await query(cancel(cancelledKey))), cancelled.winner);
  assert.deepEqual(
    JSON.parse(
      await query(`SELECT public.recover_registration_receipt('${actor}','${cancelledKey}');`),
    ),
    cancelled.winner,
  );
  console.log(
    "PASS cancellation wins, delayed registration rejected with AL410, zero households, repeat and GET recover tombstone",
  );

  const registeredKey = randomUUID();
  const registered = await race(register(registeredKey), cancel(registeredKey));
  assert.equal(registered.loser.code, 0);
  const receipt = JSON.parse(registered.loser.output);
  const original = { ...registered.winner };
  delete original.replayed;
  assert.deepEqual(receipt, original);
  assert.equal(
    await query(`SELECT count(*) FROM public.beneficiaries WHERE registered_by='${actor}';`),
    "1",
  );
  console.log(
    "PASS registration wins, cancellation returns identical original receipt and QR, one household",
  );

  const rollbackKey = randomUUID();
  const rolledBack = await race(register(rollbackKey), cancel(rollbackKey), true);
  assert.equal(rolledBack.loser.code, 0);
  assert.equal(JSON.parse(rolledBack.loser.output).status, "cancelled");
  assert.equal(
    await query(`SELECT count(*) FROM public.beneficiaries WHERE registered_by='${actor}';`),
    "1",
  );
  assert.equal(
    await query(`SELECT count(*) FROM private.registration_request_keys WHERE actor='${actor}';`),
    "3",
  );
  assert.equal(
    await query(
      `SELECT has_function_privilege('authenticated','public.cancel_registration_request(uuid,uuid)','execute');`,
    ),
    "f",
  );
  assert.equal(
    await query(
      `SELECT public.recover_registration_receipt('${actor}','${randomUUID()}') IS NULL;`,
    ),
    "t",
  );
  console.log(
    "PASS registration rollback permits cancellation, no partial household, browser RPC denied, absent receipt stays indeterminate",
  );
} finally {
  for (const child of children) child.kill();
  await query(
    `DELETE FROM public.duplicate_reviews WHERE beneficiary_id IN (SELECT id FROM public.beneficiaries WHERE registered_by='${actor}'); DELETE FROM private.registration_request_keys WHERE actor='${actor}'; DELETE FROM public.beneficiaries WHERE registered_by='${actor}'; DELETE FROM public.users WHERE id='${actor}'; DELETE FROM auth.users WHERE id='${actor}';`,
  );
  console.log("PASS synthetic actor and fixtures removed");
}
