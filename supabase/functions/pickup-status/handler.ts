// AID-204: POST /functions/v1/pickup-status, the read-only companion to API-10
// (docs/qr-pickup-contract.md section 6). Returns status and time only.
import {
  createPickupHandler,
  mapStatusResult,
  pickupDatabaseFailure,
  type PickupDependencies,
} from "../_shared/pickup.ts";

export interface PickupStatusDependencies extends PickupDependencies {
  readStatus(args: {
    p_qr_token: string;
    p_round_id: string;
    p_actor: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
}

export function createPickupStatusHandler(deps: PickupStatusDependencies) {
  return createPickupHandler(deps, false, async (input, actor) => {
    const result = await deps.readStatus({
      p_qr_token: input.qr_token,
      p_round_id: input.round_id,
      p_actor: actor,
    });
    if (result.error) return pickupDatabaseFailure(result.error);
    return mapStatusResult(result.data);
  });
}
