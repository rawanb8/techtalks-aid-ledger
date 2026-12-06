import { isBeneficiaryStatus } from "../../types/beneficiary";
import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import {
  isCount,
  parseRound,
  parseStats,
  type AssignReceipt,
} from "../../../supabase/functions/_shared/round-assignment";
import { isRecord, isUuid } from "../../../supabase/functions/_shared/distribution-creation";
import { distributionReadAdapter, DistributionReadError } from "./distribution-read";
import type { BeneficiaryQuery } from "./beneficiary-query";
import type { DemoBeneficiary } from "./types";

export interface AssignmentCandidate extends DemoBeneficiary {
  created_at: string;
  pendingDuplicateReview: boolean;
  assignedToRound: boolean;
  eligible: boolean;
}
export interface CandidatePage {
  round: AssignReceipt["round"];
  stats: AssignReceipt["stats"];
  items: AssignmentCandidate[];
  total: number;
  eligibleTotal: number;
  page: number;
  pageSize: number;
  pageCount: number;
  areas: string[];
}
export function parseCandidatePage(value: unknown, roundId: string): CandidatePage | null {
  if (!isRecord(value)) return null;
  const round = parseRound(value.round),
    stats = parseStats(value.stats);
  if (
    !round ||
    round.id !== roundId ||
    !stats ||
    !isCount(value.total) ||
    !isCount(value.eligibleTotal) ||
    value.eligibleTotal > value.total ||
    !isCount(value.page) ||
    !isCount(value.pageCount) ||
    !value.page ||
    !value.pageCount ||
    value.page > value.pageCount ||
    ![25, 50, 100].includes(value.pageSize as number) ||
    value.pageCount !== Math.max(1, Math.ceil(value.total / (value.pageSize as number))) ||
    !Array.isArray(value.items) ||
    value.items.length !==
      Math.max(
        0,
        Math.min(
          value.pageSize as number,
          value.total - (value.page - 1) * (value.pageSize as number),
        ),
      ) ||
    !Array.isArray(value.areas) ||
    !value.areas.every((area) => typeof area === "string" && Array.from(area).length <= 100)
  )
    return null;
  const items: AssignmentCandidate[] = [];
  const ids = new Set<string>();
  for (const row of value.items) {
    if (
      !isRecord(row) ||
      !isUuid(row.id) ||
      ids.has(row.id) ||
      typeof row.family_name !== "string" ||
      typeof row.area !== "string" ||
      !isBeneficiaryStatus(row.status) ||
      typeof row.created_at !== "string" ||
      !Number.isFinite(Date.parse(row.created_at)) ||
      typeof row.pendingDuplicateReview !== "boolean" ||
      typeof row.assignedToRound !== "boolean" ||
      typeof row.eligible !== "boolean" ||
      row.eligible !==
        (row.status === "active" &&
          !row.assignedToRound &&
          ["planned", "active"].includes(round.status))
    )
      return null;
    ids.add(row.id);
    items.push({
      id: row.id,
      family_name: row.family_name,
      area: row.area,
      status: row.status as AssignmentCandidate["status"],
      created_at: row.created_at,
      pendingDuplicateReview: row.pendingDuplicateReview,
      assignedToRound: row.assignedToRound,
      eligible: row.eligible,
    });
  }
  return {
    round,
    stats,
    items,
    total: value.total,
    eligibleTotal: value.eligibleTotal,
    page: value.page,
    pageSize: value.pageSize as number,
    pageCount: value.pageCount,
    areas: value.areas as string[],
  };
}
export function createAssignmentCandidateAdapter(getClient = getSupabaseBrowserClient) {
  return {
    subscribeToSession: distributionReadAdapter.subscribeToSession,
    async read(
      roundId: string,
      query: BeneficiaryQuery,
      page: number,
      pageSize: number,
      selectedIds: readonly string[],
      signal?: AbortSignal,
    ): Promise<CandidatePage> {
      if (!isUuid(roundId)) throw new DistributionReadError("invalid-round-id");
      const request = getClient().rpc("distribution_assignment_candidates", {
        p_round_id: roundId,
        p_query: { ...query, page, pageSize, selected_ids: selectedIds },
      });
      if (signal) request.abortSignal(signal);
      const { data, error, status } = await request;
      signal?.throwIfAborted();
      if (error)
        throw new DistributionReadError(
          status === 401
            ? "unauthenticated"
            : error.code === "AL403" || status === 403
              ? "forbidden"
              : "request-failed",
        );
      const parsed = parseCandidatePage(data, roundId);
      if (!parsed) throw new DistributionReadError("request-failed");
      return parsed;
    },
  };
}
export const assignmentCandidateAdapter = createAssignmentCandidateAdapter();
export type AssignmentCandidateAdapter = ReturnType<typeof createAssignmentCandidateAdapter>;
