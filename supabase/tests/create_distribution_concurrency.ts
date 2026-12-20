/** Opt-in ONLY on a disposable synthetic database. Leaves synthetic fixtures for inspection. */
import postgres from "npm:postgres@3.4.7";

const enabled = Deno.env.get("AID128_DATABASE_TARGET") === "isolated-synthetic-only";
const url = Deno.env.get("AID128_TEST_DATABASE_URL");
Deno.test({
  name: "AID-128: independent sessions serialize same-key commit, conflict and rollback",
  ignore: !enabled || !url,
  async fn() {
    const db = postgres(url!, {
      max: 3,
      connection: { statement_timeout: 15000, lock_timeout: 10000 },
    });
    const actor = crypto.randomUUID();
    const household = crypto.randomUUID();
    try {
      await db`insert into auth.users(id,email) values (${actor}, ${`aid128-${actor}@example.test`})`;
      await db`insert into public.users(id,full_name,role) values (${actor}, 'AID128 Synthetic Coordinator', 'coordinator')`;
      await db`insert into public.beneficiaries(id,family_name,area,registered_by) values (${household}, 'AID128 Synthetic Family', 'Test area', ${actor})`;
      for (const scenario of ["commit", "conflict", "rollback", "empty-reload"] as const) {
        const ids = scenario === "empty-reload" ? [] : [household];
        const key = crypto.randomUUID();
        const name = `AID128 ${scenario} ${key}`;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        let ready!: () => void;
        const started = new Promise<void>((resolve) => {
          ready = resolve;
        });
        let firstId = "";
        const first = db
          .begin(async (tx) => {
            const [result] =
              await tx`select public.create_distribution_round(${name}, '2026-12-10'::date, CASE WHEN ${ids.length === 0} THEN '{}'::uuid[] ELSE array[${household}::uuid] END, ${actor}::uuid, ${key}::uuid) as receipt`;
            firstId = result.receipt.round.id;
            ready();
            await gate;
            if (scenario === "rollback") throw new Error("Synthetic intentional rollback");
          })
          .then(
            () => null,
            (error) => error,
          );
        await Promise.race([
          started,
          first.then((error) => {
            if (error) throw error;
          }),
        ]);
        let finished = false;
        const second =
          db`select public.create_distribution_round(${scenario === "conflict" ? `${name} different` : name}, '2026-12-10'::date, CASE WHEN ${ids.length === 0} THEN '{}'::uuid[] ELSE array[${household}::uuid] END, ${actor}::uuid, ${key}::uuid) as receipt`.then(
            (result) => {
              finished = true;
              return { result, error: null };
            },
            (error) => {
              finished = true;
              return { result: null, error };
            },
          );
        try {
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (finished)
            throw new Error("Second independent session did not wait for the claimed key");
        } finally {
          release();
        }
        const firstError = await first;
        if (scenario !== "rollback" && firstError) throw firstError;
        if (scenario === "rollback" && firstError?.message !== "Synthetic intentional rollback")
          throw new Error("Expected the first creation transaction to abort");
        const outcome = await second;
        if (scenario === "conflict") {
          if (outcome.error?.code !== "AL409")
            throw new Error("Different payload did not conflict");
        } else {
          if (outcome.error) throw outcome.error;
          const receipt = outcome.result![0].receipt;
          if (receipt.replayed !== (scenario === "commit" || scenario === "empty-reload"))
            throw new Error("Incorrect replay status");
          if ((scenario === "commit" || scenario === "empty-reload") && receipt.round.id !== firstId)
            throw new Error("Same key created a second round");
          if (scenario === "rollback" && receipt.round.id === firstId)
            throw new Error("Aborted round survived");
        }
        const [count] =
          await db`select count(*)::int as total from public.distribution_rounds where name = ${name}`;
        if (count.total !== 1) throw new Error("Expected exactly one committed round per key");
        const [membership] =
          await db`select count(*)::int as total from public.round_beneficiaries rb join public.distribution_rounds r on r.id=rb.round_id where r.name=${name}`;
        if (membership.total !== ids.length) throw new Error("Unexpected committed membership count");
      }
    } finally {
      await db.end({ timeout: 5 });
    }
  },
});
