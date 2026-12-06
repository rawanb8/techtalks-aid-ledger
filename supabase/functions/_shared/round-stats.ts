/** Current workload and historical totals (AID-179; semantic approval pending).
 * assigned retains all memberships; completed retains all pickups; pending counts
 * active, uncollected members. completed + pending <= assigned.
 * Creation replay receipts remain immutable transaction-time snapshots.
 */
export interface RoundStats {
  assigned: number;
  completed: number;
  pending: number;
}
