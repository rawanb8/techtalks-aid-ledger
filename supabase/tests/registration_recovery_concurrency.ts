/** Opt-in only on a disposable synthetic database. Cleans up its own fixtures. */
import postgres from "npm:postgres@3.4.7";

const url = Deno.env.get("AID215_TEST_DATABASE_URL");

class VerificationError extends Error {}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new VerificationError(message);
}

Deno.test({
  name:
    "registration same-key concurrency, conflict, rollback and committed recovery",
  ignore: Deno.env.get("AID215_DATABASE_TARGET") !== "isolated-synthetic-only",
  async fn() {
    check(
      Deno.env.get("AID215_DATABASE_TARGET") === "isolated-synthetic-only" &&
        url,
      "Set the isolated synthetic database target and connection URL before running",
    );
    const options = {
      max: 1,
      ssl: "require" as const,
      prepare: false,
      onnotice: () => {},
      connection: { statement_timeout: 30000 },
    };
    const writer = postgres(url, options);
    const retry = postgres(url, options);
    const observer = postgres(url, options);
    const actor = crypto.randomUUID();
    console.log(`Synthetic fixture actor: ${actor}`);
    let created = false;
    let stage = "fixture setup";
    try {
      await observer.begin(async (tx) => {
        await tx`insert into auth.users(id,email) values (${actor}, ${
          "aid215-" + actor + "@example.test"
        })`;
        await tx`insert into public.users(id,full_name,role) values (${actor}, 'Synthetic Staff', 'volunteer')`;
      });
      created = true;

      for (const scenario of ["commit", "conflict", "rollback"]) {
        stage = scenario;
        const key = crypto.randomUUID();
        const name = "Recovery " + key;
        const area = "Synthetic Recovery " + actor;
        const expectedTotal = scenario === "commit" ? 1 : 2;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        let ready!: (
          value: { pid: number; receipt: Record<string, unknown> },
        ) => void;
        const started = new Promise<
          { pid: number; receipt: Record<string, unknown> }
        >((resolve) => {
          ready = resolve;
        });
        const first = writer.begin(async (tx) => {
          const [row] =
            await tx`select pg_backend_pid() as pid, public.register_beneficiary_keyed(${name}, null, ${area}, ${actor}, ${key}) as receipt`;
          ready({ pid: row.pid, receipt: row.receipt });
          await gate;
          if (scenario === "rollback") throw new Error("intentional rollback");
        }).then(() => null, (error) => error);
        let second:
          | Promise<{ receipt: Record<string, unknown> | null; error: unknown }>
          | undefined;
        try {
          const original = await Promise.race([
            started,
            first.then(() => {
              throw new Error("First transaction ended before registration");
            }),
          ]);
          check(
            original.receipt.replayed === false,
            "First request was not a new registration",
          );
          const { replayed: _replayed, ...snapshot } = original.receipt;
          const [lookup] =
            await observer`select pg_backend_pid() as pid, public.recover_registration_receipt(${actor}, ${key}) is null as invisible`;
          check(
            lookup.pid !== original.pid && lookup.invisible,
            "Uncommitted receipt visible or observer session reused",
          );

          if (scenario !== "rollback") {
            const [session] = await retry`select pg_backend_pid() as pid`;
            check(
              session.pid !== original.pid && session.pid !== lookup.pid,
              "Expected independent retry session",
            );
            second = retry`select public.register_beneficiary_keyed(${
              scenario === "conflict" ? name + " changed" : name
            }, null, ${area}, ${actor}, ${key}) as receipt`
              .then(
                (rows) => ({ receipt: rows[0].receipt, error: null }),
                (error) => ({ receipt: null, error }),
              );
            // Observe actual PostgreSQL lock contention, rather than assuming a delayed promise is blocked.
            const deadline = Date.now() + 10000;
            let blocked = false;
            while (Date.now() < deadline) {
              const [lock] =
                await observer`select ${original.pid}::int = any(pg_blocking_pids(${session.pid}::int)) as blocked`;
              if (lock.blocked) {
                blocked = true;
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
            check(
              blocked,
              "Concurrent retry never waited on the first transaction",
            );
          }
          release();
          const firstError = await first;
          if (scenario === "rollback") {
            check(
              firstError?.message === "intentional rollback",
              "Expected intentional transaction abort",
            );
            const [state] = await observer`select
              (select count(*)::int from public.beneficiaries where registered_by=${actor} and family_name=${name}) as households,
              (select count(*)::int from private.registration_request_keys where actor=${actor} and idempotency_key=${key}) as receipts,
              public.recover_registration_receipt(${actor}, ${key}) is null as absent`;
            check(
              state.households === 0 && state.receipts === 0 && state.absent,
              "Rollback left partial registration data",
            );
            console.log(
              "PASS: rollback left zero households and receipts before retry",
            );
            const [replacement] =
              await retry`select public.register_beneficiary_keyed(${name}, null, ${area}, ${actor}, ${key}) as receipt`;
            check(
              replacement.receipt.replayed === false &&
                replacement.receipt.id !== snapshot.id,
              "Retry after rollback did not create a new registration",
            );
            const [counts] = await observer`select
              (select count(*)::int from public.beneficiaries where registered_by=${actor}) as households,
              (select count(*)::int from private.registration_request_keys where actor=${actor}) as receipts`;
            check(
              counts.households === 3 && counts.receipts === 3,
              "Unexpected counts after rollback retry",
            );
            console.log(
              "PASS: retry after rollback created exactly one new household and receipt",
            );
          } else {
            check(!firstError, "First transaction failed to commit");
            const outcome = await second!;
            if (scenario === "conflict") {
              check(
                (outcome.error as { code?: string } | null)?.code === "AL409",
                "Expected AL409 conflict",
              );
            } else {
              check(
                !outcome.error && outcome.receipt?.replayed === true,
                "Expected successful replay",
              );
              const { replayed: _retryReplayed, ...retrySnapshot } =
                outcome.receipt;
              const [equal] = await observer`select ${
                observer.json(retrySnapshot as postgres.JSONValue)
              }::jsonb = ${
                observer.json(snapshot as postgres.JSONValue)
              }::jsonb as matches`;
              check(
                equal.matches,
                "Replay did not return the original full receipt",
              );
            }
            const [state] = await observer`select
              (select count(*)::int from public.beneficiaries where registered_by=${actor}) as households,
              (select count(*)::int from private.registration_request_keys where actor=${actor}) as receipts,
              (select count(*)::int from private.registration_request_keys where actor=${actor} and idempotency_key=${key}) as key_receipts,
              pg_backend_pid() as recovery_pid,
              public.recover_registration_receipt(${actor}, ${key}) = ${
              observer.json(snapshot as postgres.JSONValue)
            }::jsonb as recovered,
              exists(select 1 from public.beneficiaries b where b.registered_by=${actor}
                and b.id=${snapshot
              .id as string}::uuid and b.qr_token=${snapshot
              .qr_token as string}::uuid) as original_household`;
            check(
              state.households === expectedTotal &&
                state.receipts === expectedTotal && state.key_receipts === 1,
              "Unexpected household or receipt count",
            );
            check(
              state.recovery_pid !== original.pid && state.recovered &&
                state.original_household,
              "Committed recovery did not preserve the original receipt and household QR",
            );
            console.log(
              scenario === "commit"
                ? "PASS: concurrent identical requests, one household and receipt, full replay and independent committed recovery"
                : "PASS: changed input rejected with AL409, counts and original receipt preserved",
            );
          }
        } finally {
          release();
          await first;
          await second;
        }
      }
    } catch (error) {
      // Report only a safe error code and assertion text, never database query values.
      const code = (error as { code?: unknown } | null)?.code;
      const safeCode = typeof code === "string" && /^[A-Z0-9_]+$/.test(code)
        ? ` (code ${code})`
        : "";
      const detail = error instanceof VerificationError
        ? `: ${error.message}`
        : "";
      throw new Error(
        `Registration verification failed during ${stage}${safeCode}${detail}`,
      );
    } finally {
      try {
        if (created) {
          await observer.begin(async (tx) => {
            await tx`delete from public.duplicate_reviews where beneficiary_id in (select id from public.beneficiaries where registered_by=${actor})`;
            await tx`delete from private.registration_request_keys where actor=${actor}`;
            await tx`delete from public.beneficiaries where registered_by=${actor}`;
            await tx`delete from public.users where id=${actor}`;
            await tx`delete from auth.users where id=${actor}`;
          });
          console.log("PASS: synthetic fixtures removed");
        }
      } catch {
        throw new Error(
          `Fixture cleanup failed for synthetic actor ${actor}; use the documented cleanup SQL`,
        );
      } finally {
        await Promise.all([
          writer.end({ timeout: 5 }),
          retry.end({ timeout: 5 }),
          observer.end({ timeout: 5 }),
        ]);
      }
    }
  },
});
