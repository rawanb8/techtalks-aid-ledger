"use client";
import { useCallback } from "react";
import {
  assignmentCandidateAdapter,
  type AssignmentCandidateAdapter,
} from "./assignment-candidates";
import type { BeneficiaryQuery } from "./beneficiary-query";
import { useDistributionRead } from "./use-distribution-reads";

export function useAssignmentCandidates(
  roundId: string,
  query: BeneficiaryQuery,
  page: number,
  pageSize: number,
  selectedKey: string,
  adapter: AssignmentCandidateAdapter = assignmentCandidateAdapter,
) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      const data = await adapter.read(
        roundId,
        query,
        page,
        pageSize,
        JSON.parse(selectedKey) as string[],
        signal,
      );
      return { status: "success" as const, data };
    },
    [roundId, query, page, pageSize, selectedKey, adapter],
  );
  return useDistributionRead(adapter, load);
}
