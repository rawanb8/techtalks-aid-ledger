/** Explicitly opt-in disposable synthetic database only. Fixtures are intentionally retained. */
import postgres from "npm:postgres@3.4.7";

const url = Deno.env.get("AID211_TEST_DATABASE_URL");
Deno.test({
  name: "AID-211: activation/item serialization, rollback, and completion/assignment races",
  ignore: Deno.env.get("AID211_DATABASE_TARGET") !== "isolated-synthetic-only" || !url,
  async fn() {
    const db = postgres(url!, {
      max: 3,
      connection: { statement_timeout: 15000, lock_timeout: 10000 },
    });
    let a: Awaited<ReturnType<typeof db.reserve>> | undefined;
    let b: Awaited<ReturnType<typeof db.reserve>> | undefined;
    try {
      const actor = crypto.randomUUID();
      await db`insert into auth.users(id,email) values (${actor},${`aid211-${actor}@example.test`})`;
      await db`insert into public.users(id,full_name,role) values (${actor},'AID211 Synthetic Coordinator','coordinator')`;
      a = await db.reserve();
      b = await db.reserve();
      const [{ pid }] = await b`select pg_backend_pid() as pid`;
      for (const scenario of [
        "edit-first",
        "activation-first",
        "activation-rollback",
        "edit-rollback",
        "complete-first",
        "assignment-first",
      ] as const) {
        const roundId = crypto.randomUUID(),
          itemId = crypto.randomUUID();
        const completion = scenario === "complete-first" || scenario === "assignment-first";
        await db`insert into public.distribution_rounds(id,name,distribution_date,status,created_by)
          values(${roundId},${`AID211 ${scenario}`},'2026-12-13',${completion ? "active" : "planned"},${actor})`;
        await db`insert into public.round_items(id,round_id,item_name,quantity_per_family) values(${itemId},${roundId},'Rice',1)`;
        const historical = crypto.randomUUID(),
          candidate = crypto.randomUUID();
        await db`insert into public.beneficiaries(id,family_name,area,registered_by)
          values(${historical},'AID211 History','Test area',${actor}),(${candidate},'AID211 Candidate','Test area',${actor})`;
        const [membership] =
          await db`insert into public.round_beneficiaries(round_id,beneficiary_id) values(${roundId},${historical}) returning id`;
        const [pickup] = completion
          ? await db`insert into public.pickups(round_beneficiary_id,verified_by) values(${membership.id},${actor}) returning *`
          : [];
        let ready!: () => void, release!: () => void;
        const started = new Promise<void>((resolve) => {
          ready = resolve;
        });
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const first = a
          .begin(async (tx) => {
            if (scenario === "edit-first" || scenario === "edit-rollback")
              await tx`select public.manage_round_item(${roundId}::uuid,'update',${itemId}::uuid,'Rice',2,${actor}::uuid)`;
            else if (scenario === "assignment-first")
              await tx`select public.assign_round_households(${roundId}::uuid,array[${candidate}::uuid],${actor}::uuid)`;
            else
              await tx`select public.transition_distribution_round(${roundId}::uuid,${completion ? "completed" : "active"},${actor}::uuid)`;
            ready();
            await gate;
            if (scenario.endsWith("rollback")) throw new Error("Intentional synthetic rollback");
          })
          .then(
            () => null,
            (error: unknown) => error,
          );
        let second: Promise<{ error: unknown }> | undefined;
        try {
          await Promise.race([
            started,
            first.then((error) => {
              if (error) throw error;
            }),
          ]);
          const query =
            scenario === "edit-first" ||
            scenario === "edit-rollback" ||
            scenario === "assignment-first"
              ? b`select public.transition_distribution_round(${roundId}::uuid,${completion ? "completed" : "active"},${actor}::uuid)`
              : scenario === "complete-first"
                ? b`select public.assign_round_households(${roundId}::uuid,array[${candidate}::uuid],${actor}::uuid)`
                : b`select public.manage_round_item(${roundId}::uuid,'update',${itemId}::uuid,'Rice',2,${actor}::uuid)`;
          second = query.then(
            () => ({ error: null }),
            (error: unknown) => ({ error }),
          );
          const deadline = Date.now() + 5000;
          let waiting = false;
          while (Date.now() < deadline) {
            const [row] = await db`select wait_event_type from pg_stat_activity where pid=${pid}`;
            if (row?.wait_event_type === "Lock") {
              waiting = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          if (!waiting) throw new Error(`No database lock wait observed: ${scenario}`);
          release();
          const [firstError, result] = await Promise.all([first, second]);
          if (Boolean(firstError) !== scenario.endsWith("rollback"))
            throw new Error(`Unexpected first transaction result: ${scenario}`);
          const shouldReject = scenario === "activation-first" || scenario === "complete-first";
          const errorCode =
            result.error && typeof result.error === "object" && "code" in result.error
              ? result.error.code
              : null;
          if (shouldReject ? errorCode !== "AL409" : result.error !== null)
            throw new Error(`Unexpected waiting transaction result: ${scenario}`);
          const [state] =
            await db`select status from public.distribution_rounds where id=${roundId}`;
          const [aid] =
            await db`select quantity_per_family from public.round_items where id=${itemId}`;
          const [members] =
            await db`select count(*)::int as n from public.round_beneficiaries where round_id=${roundId}`;
          const expectedStatus = completion
            ? "completed"
            : scenario === "activation-rollback"
              ? "planned"
              : "active";
          const expectedQuantity =
            scenario === "edit-first" || scenario === "activation-rollback" ? 2 : 1;
          if (
            state.status !== expectedStatus ||
            aid.quantity_per_family !== expectedQuantity ||
            members.n !== (scenario === "assignment-first" ? 2 : 1)
          )
            throw new Error(`Incorrect persisted state: ${scenario}`);
          if (pickup) {
            const [after] = await db`select * from public.pickups where id=${pickup.id}`;
            if (JSON.stringify(after) !== JSON.stringify(pickup))
              throw new Error(`Historical pickup changed: ${scenario}`);
          }
        } finally {
          release();
          await Promise.allSettled([first, ...(second ? [second] : [])]);
        }
      }
    } finally {
      a?.release();
      b?.release();
      await db.end({ timeout: 2 });
    }
  },
});
