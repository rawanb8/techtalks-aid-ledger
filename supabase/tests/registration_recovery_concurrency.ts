/** Opt-in only on a disposable synthetic database. Leaves synthetic fixtures. */
import postgres from "npm:postgres@3.4.7";

const url = Deno.env.get("AID215_TEST_DATABASE_URL");
Deno.test({
  name: "registration same-key concurrency, conflict and rollback",
  ignore: Deno.env.get("AID215_DATABASE_TARGET") !== "isolated-synthetic-only" || !url,
  async fn() {
    const db = postgres(url!, { max: 3, connection: { statement_timeout: 15000 } });
    const actor = crypto.randomUUID();
    try {
      await db`insert into auth.users(id,email) values (${actor}, ${"aid215-" + actor + "@example.test"})`;
      await db`insert into public.users(id,full_name,role) values (${actor}, 'Synthetic Staff', 'volunteer')`;
      for (const scenario of ["commit", "conflict", "rollback"]) {
        const key = crypto.randomUUID();
        const name = "Recovery " + key;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        let firstId = "";
        let ready!: () => void;
        const started = new Promise<void>((resolve) => { ready = resolve; });
        const first = db.begin(async (tx) => {
          const [row] = await tx`select public.register_beneficiary_keyed(${name}, null, 'Tyre', ${actor}, ${key}) as receipt`;
          firstId = row.receipt.id;
          ready();
          await gate;
          if (scenario === "rollback") throw new Error("intentional rollback");
        }).then(() => null, (error) => error);
        await Promise.race([started, first.then((error) => { if (error) throw error; })]);
        let secondFinished = false;
        const second = db`select public.register_beneficiary_keyed(${scenario === "conflict" ? name + " changed" : name}, null, 'Tyre', ${actor}, ${key}) as receipt`
          .then((rows) => ({ rows, error: null }), (error) => ({ rows: null, error }))
          .finally(() => { secondFinished = true; });
        try {
          const [lookup] = await db`select public.recover_registration_receipt(${actor}, ${key}) as receipt`;
          if (lookup.receipt !== null) throw new Error("Uncommitted receipt visible");
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (secondFinished) throw new Error("Concurrent retry did not wait");
        } finally {
          release();
        }
        const firstError = await first;
        const outcome = await second;
        if (scenario === "rollback") {
          if (firstError?.message !== "intentional rollback") throw new Error("Expected abort");
        } else if (firstError) throw firstError;
        if (scenario === "conflict") {
          if (outcome.error?.code !== "AL409") throw new Error("Expected conflict");
        } else {
          if (outcome.error) throw outcome.error;
          const receipt = outcome.rows![0].receipt;
          if (receipt.replayed !== (scenario === "commit") ||
              (receipt.id === firstId) !== (scenario === "commit")) {
            throw new Error("Incorrect retry receipt");
          }
        }
        const [count] = await db`select count(*)::int as total from public.beneficiaries where registered_by = ${actor} and family_name = ${name}`;
        if (count.total !== 1) throw new Error("Expected one committed household");
      }
    } finally {
      await db.end({ timeout: 5 });
    }
  },
});
