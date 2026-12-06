/** Run ONLY in an explicitly authorized disposable synthetic database. Leaves fixtures. */
import postgres from "npm:postgres@3.4.7";

const url = Deno.env.get("AID129_TEST_DATABASE_URL");
Deno.test({
  name: "AID-129: competing assignments, round-state race, and household-eligibility race",
  ignore: Deno.env.get("AID129_DATABASE_TARGET") !== "isolated-synthetic-only" || !url,
  async fn() {
    const db = postgres(url!, {
      max: 3,
      connection: { statement_timeout: 15000, lock_timeout: 10000 },
    });
    const actor = crypto.randomUUID();
    let connectionA: Awaited<ReturnType<typeof db.reserve>> | undefined;
    let connectionB: Awaited<ReturnType<typeof db.reserve>> | undefined;
    try {
      await db`insert into auth.users(id,email) values (${actor}, ${`aid129-${actor}@example.test`})`;
      await db`insert into public.users(id,full_name,role) values (${actor}, 'AID129 Synthetic Coordinator', 'coordinator')`;
      connectionA = await db.reserve();
      connectionB = await db.reserve();
      const a = connectionA,
        b = connectionB;
      const [{ pid }] = await b`select pg_backend_pid() as pid`;
      for (const scenario of [
        "competing",
        "completed",
        "cancelled",
        "inactive",
        "duplicate",
        "abort",
      ] as const) {
        const household = crypto.randomUUID(),
          roundId = crypto.randomUUID();
        await db`insert into public.beneficiaries(id,family_name,area,registered_by) values (${household}, 'AID129 Synthetic Family', 'Test area', ${actor})`;
        await db`insert into public.distribution_rounds(id,name,distribution_date,status,created_by) values (${roundId}, ${`AID129 ${scenario} ${roundId}`}, '2026-12-10', 'active', ${actor})`;
        const historyHousehold = crypto.randomUUID();
        await db`insert into public.beneficiaries(id,family_name,area,registered_by) values (${historyHousehold}, 'AID131 Historical Family', 'Test area', ${actor})`;
        const [history] =
          await db`insert into public.round_beneficiaries(round_id,beneficiary_id) values (${roundId},${historyHousehold}) returning *`;
        const [pickup] =
          await db`insert into public.pickups(round_beneficiary_id,verified_by) values (${history.id},${actor}) returning *`;
        let insertedId = "";
        let release!: () => void, ready!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
          }),
          started = new Promise<void>((resolve) => {
            ready = resolve;
          });
        const first = a
          .begin(async (tx) => {
            if (scenario === "competing" || scenario === "abort") {
              const [row] =
                await tx`select public.assign_round_households(${roundId}::uuid,array[${household}::uuid],${actor}::uuid) as receipt`;
              insertedId = row.receipt.assignments[0].id;
            } else if (scenario === "completed" || scenario === "cancelled")
              await tx`update public.distribution_rounds set status=${scenario} where id=${roundId}`;
            else await tx`update public.beneficiaries set status=${scenario} where id=${household}`;
            ready();
            await gate;
            if (scenario === "abort") throw new Error("Intentional synthetic abort");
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
        const second =
          b`select public.assign_round_households(${roundId}::uuid,array[${household}::uuid],${actor}::uuid) as receipt`.then(
            (rows) => ({ rows, error: null }),
            (error) => ({ rows: null, error }),
          );
        try {
          // Observe PostgreSQL lock waiting, not merely a delayed JavaScript promise.
          const deadline = Date.now() + 5000;
          let locked = false;
          while (Date.now() < deadline) {
            const [activity] =
              await db`select wait_event_type from pg_stat_activity where pid=${pid}`;
            if (activity?.wait_event_type === "Lock") {
              locked = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          if (!locked)
            throw new Error("Second independent backend did not wait on the expected lock");
        } finally {
          release();
        }
        const firstError = await first;
        if (scenario !== "abort" && firstError) throw firstError;
        if (scenario === "abort" && firstError?.message !== "Intentional synthetic abort")
          throw new Error("Expected the first assignment transaction to abort");
        const outcome = await second;
        if (["completed", "cancelled", "inactive", "duplicate"].includes(scenario)) {
          if (outcome.error?.code !== "AL409")
            throw new Error("State/eligibility race did not reject atomically");
        } else {
          if (outcome.error) throw outcome.error;
          const receipt = outcome.rows![0].receipt;
          if (
            receipt.added_count !== (scenario === "competing" ? 0 : 1) ||
            receipt.already_assigned_count !== (scenario === "competing" ? 1 : 0)
          )
            throw new Error("Incorrect competing assignment outcome");
          if (
            receipt.stats.assigned !== 2 ||
            receipt.stats.completed !== 1 ||
            receipt.stats.pending !== 1
          )
            throw new Error("Concurrent receipt lost historical pickup totals");
          if (scenario === "abort" && receipt.assignments[0].id === insertedId)
            throw new Error("Rolled-back assignment identity survived");
        }
        const [stored] =
          await db`select count(*)::int as total from public.round_beneficiaries where round_id=${roundId}`;
        if (stored.total !== (["competing", "abort"].includes(scenario) ? 2 : 1))
          throw new Error("Incorrect committed membership count");
        const [membership] =
          await db`select id from public.round_beneficiaries where round_id=${roundId} and beneficiary_id=${household}`;
        if (scenario === "competing" && membership?.id !== insertedId)
          throw new Error("Competing request replaced the committed assignment identity");
        const [storedHistory] =
          await db`select * from public.round_beneficiaries where id=${history.id}`;
        const [storedPickup] = await db`select * from public.pickups where id=${pickup.id}`;
        if (
          JSON.stringify(storedHistory) !== JSON.stringify(history) ||
          JSON.stringify(storedPickup) !== JSON.stringify(pickup)
        )
          throw new Error("Concurrent operation changed historical assignment or pickup");
      }
    } finally {
      connectionA?.release();
      connectionB?.release();
      await db.end({ timeout: 5 });
    }
  },
});
