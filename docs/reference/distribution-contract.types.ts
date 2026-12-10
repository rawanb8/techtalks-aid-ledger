// AID-127 reference types, consumed by the browser write client.
// Removal remains reference-only. Runtime validation lives in the API adapters.
import type { RoundStats } from '../../supabase/functions/_shared/round-stats';
export type { RoundStats } from '../../supabase/functions/_shared/round-stats';
import type { CreateReceipt } from '../../supabase/functions/_shared/distribution-creation';
import type { AssignReceipt } from '../../supabase/functions/_shared/round-assignment';
export type { CreateDistributionRequest, CreateReceipt } from '../../supabase/functions/_shared/distribution-creation';
export type { AssignReceipt } from '../../supabase/functions/_shared/round-assignment';
export type UUID = string;
export type IsoDate = string;
export type IsoTimestamp = string;
export type RoundStatus = 'planned' | 'active' | 'completed' | 'cancelled';
export type CreateDistributionHeaders = { 'Idempotency-Key': UUID };
export type ManageRoundAssignmentRequest = {
  action: 'assign' | 'remove';
  round_id: UUID;
  beneficiary_ids: UUID[];
};
export type RoundSummary = {
  id: UUID;
  name: string;
  distribution_date: IsoDate;
  status: RoundStatus;
};
export type AssignmentIdentity = {
  id: UUID;
  round_id: UUID;
  beneficiary_id: UUID;
  assigned_at: IsoTimestamp;
};
export type RemoveReceipt = {
  round: RoundSummary;
  removed_count: number;
  already_unassigned_count: number;
  rejected_count: 0;
  removed_beneficiary_ids: UUID[];
  stats: RoundStats;
};
export type IneligibleReason = 'not_found' | 'household_inactive' | 'household_duplicate';
export type Rejected<R extends string> = { beneficiary_id: UUID; reason: R };
export type SimpleErrorCode = 'INVALID_INPUT' | 'SIGN_IN_REQUIRED' | 'FORBIDDEN' |
  'ROUND_NOT_FOUND' | 'METHOD_NOT_ALLOWED' | 'ROUND_NOT_ASSIGNABLE' |
  'IDEMPOTENCY_KEY_REUSED' | 'PAYLOAD_TOO_LARGE' | 'RATE_LIMITED' | 'INTERNAL' | 'SERVICE_UNAVAILABLE';
export type DistributionError = { code: SimpleErrorCode; message: string; details?: never } |
  { code: 'HOUSEHOLDS_NOT_ELIGIBLE'; message: string; details: { rejected: Rejected<IneligibleReason>[] } } |
  { code: 'PICKUP_HISTORY_PROTECTED'; message: string; details: { rejected: Rejected<'pickup_exists'>[] } };
export type DistributionResponse<T> = { success: true; data: T } |
  { success: false; error: DistributionError };
export type CreateDistributionResponse = DistributionResponse<CreateReceipt>;
export type AssignDistributionResponse = DistributionResponse<AssignReceipt>;
export type RemoveDistributionResponse = DistributionResponse<RemoveReceipt>;
