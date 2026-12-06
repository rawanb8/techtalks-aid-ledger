// AID-127 reference types; no runtime validation or live client implied.
export type UUID = string;
export type IsoDate = string;
export type IsoTimestamp = string;
export type RoundStatus = 'planned' | 'active' | 'completed' | 'cancelled';
export type CreateDistributionRequest = {
  name: string;
  distribution_date: IsoDate;
  beneficiary_ids?: UUID[];
};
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
/** AID-179: historical assigned; all completed pickups; active uncollected pending.
 * completed + pending <= assigned. Creation replays are immutable historical snapshots. */
export type RoundStats = { assigned: number; completed: number; pending: number };
export type AssignmentIdentity = {
  id: UUID;
  round_id: UUID;
  beneficiary_id: UUID;
  assigned_at: IsoTimestamp;
};
export type AssignReceipt = {
  round: RoundSummary;
  added_count: number;
  already_assigned_count: number;
  rejected_count: 0;
  assignments: AssignmentIdentity[];
  stats: RoundStats;
};
export type CreateReceipt = Omit<AssignReceipt, 'round'> & {
  round: RoundSummary & { status: 'planned' };
  replayed: boolean;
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
