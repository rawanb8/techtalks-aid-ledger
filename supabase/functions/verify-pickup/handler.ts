// AID-204: API-10 POST /functions/v1/verify-pickup (docs/qr-pickup-contract.md).
// confirm=false checks eligibility without writing; confirm=true records one pickup
// atomically. The verifier is always the verified session user, never the body.
import {
  createPickupHandler,
  mapVerifyResult,
  pickupDatabaseFailure,
  type PickupDependencies,
} from "../_shared/pickup.ts";

export interface VerifyPickupDependencies extends PickupDependencies {
  verify(args: {
    p_qr_token: string;
    p_round_id: string;
    p_verifier: string;
    p_confirm: boolean;
  }): PromiseLike<{ data: unknown; error: unknown }>;
}

export function createVerifyPickupHandler(deps: VerifyPickupDependencies) {
  return createPickupHandler(deps, true, async (input, actor) => {
    const result = await deps.verify({
      p_qr_token: input.qr_token,
      p_round_id: input.round_id,
      p_verifier: actor,
      p_confirm: input.confirm === true,
    });
    if (result.error) return pickupDatabaseFailure(result.error);
    return mapVerifyResult(result.data, input);
  });
}
