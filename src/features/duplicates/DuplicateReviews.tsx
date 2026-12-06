"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "../../components/ui/Alert";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { LoadingState } from "../../components/ui/LoadingState";
import { PageHeader } from "../../components/ui/PageHeader";
import { useRole } from "../../providers/RoleProvider";
import {
  DUPLICATE_REASON_LABELS,
  type DuplicateReviewDetails,
  type DuplicateDecision,
} from "../../types/duplicate-review";
import { readReviewHouseholds, type DirectoryBeneficiary } from "../beneficiaries/directory-api";
import { readPendingReviews, reviewDuplicate } from "./review-api";

export function DuplicateReviews() {
  const role = useRole();
  const [reviews, setReviews] = useState<DuplicateReviewDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "warning" | "danger";
    text: string;
  } | null>(null);
  const [households, setHouseholds] = useState<DirectoryBeneficiary[]>([]);
  const locked = useRef(false);
  const generation = useRef(0);
  const cancelReads = useCallback(() => {
    generation.current++;
  }, []);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setLoadError(false);
    setReviews([]);
    try {
      const records = await readPendingReviews();
      if (current !== generation.current) return false;
      setReviews(records);
      return true;
    } catch {
      if (current === generation.current) setLoadError(true);
      return false;
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Synchronize the external read model whenever Next activates this route.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (role === "coordinator") void refresh();
    return cancelReads;
  }, [role, refresh, cancelReads]);

  async function decide(review: DuplicateReviewDetails, decision: DuplicateDecision) {
    if (locked.current || loading || loadError || role !== "coordinator") return;
    locked.current = true;
    setPending(review.review_id);
    setNotice(null);
    setHouseholds([]);
    try {
      const result = await reviewDuplicate({ review_id: review.review_id, decision });
      // Re-query all remaining warnings; resolving one pair never clears the others.
      const [queueRefreshed, currentHouseholds] = await Promise.all([
        refresh(),
        readReviewHouseholds([review.beneficiary_id, review.matched_beneficiary_id]),
      ]);
      if (!queueRefreshed) {
        setNotice({
          tone: "danger",
          text: "The queue refresh failed after the decision request. Refresh the queue before taking another action.",
        });
        return;
      }
      setHouseholds(currentHouseholds);
      setNotice(
        result.success
          ? {
              tone: "success",
              text:
                result.data.status === "confirmed"
                  ? "Duplicate confirmed. The newly registered household is marked duplicate. No records were merged or deleted."
                  : "Review dismissed. Neither household's status was changed.",
            }
          : { tone: result.conflict ? "warning" : "danger", text: result.message },
      );
    } catch {
      setLoadError(true);
      setNotice({
        tone: "danger",
        text: "The household refresh failed after the decision request. Refresh the queue before taking another action.",
      });
    } finally {
      setPending(null);
      locked.current = false;
    }
  }

  if (role !== "coordinator")
    return <Alert tone="danger">Only coordinators may access duplicate reviews.</Alert>;
  return (
    <>
      <PageHeader
        title="Duplicate Reviews"
        kicker="Coordinator workspace"
        description="Compare possible matches and decide each pair. Pending warnings do not block registration or distribution assignment."
        actions={
          <Button
            variant="secondary"
            onClick={() => void refresh()}
            disabled={loading || !!pending}
          >
            Refresh reviews
          </Button>
        }
      />
      {notice && (
        <Alert tone={notice.tone} className="mb-4">
          {notice.text}
        </Alert>
      )}
      {households.length > 0 && (
        <div role="status" className="mb-4 text-sm text-ink-muted">
          Current household statuses:{" "}
          {households
            .map((household) => `${household.family_name}: ${household.status}`)
            .join("; ")}
        </div>
      )}
      {loading ? (
        <LoadingState layout="content" />
      ) : loadError ? (
        <Alert tone="danger" title="Could not refresh duplicate reviews">
          Refresh the queue before deciding. Previous rows are hidden to avoid acting on stale data.
        </Alert>
      ) : reviews.length === 0 ? (
        <EmptyState
          icon="duplicates"
          title="No pending duplicate reviews"
          description="New possible matches will appear here for coordinator review."
        />
      ) : (
        <div className="space-y-6">
          {reviews.map((review) => (
            <Card
              key={review.review_id}
              role="region"
              aria-label={`Review ${review.family_name} and ${review.matched_family_name}`}
            >
              <div className="mb-4 flex flex-wrap gap-2">
                <Badge tone="warning">Pending review</Badge>
                <Badge>
                  Similarity:{" "}
                  {review.match_score === null
                    ? "Not available"
                    : `${Math.round(review.match_score * 100)}%`}
                </Badge>
                {review.match_reasons.map((reason) => (
                  <Badge key={reason}>{DUPLICATE_REASON_LABELS[reason] ?? reason}</Badge>
                ))}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Household
                  label="Newly registered household"
                  name={review.family_name}
                  id={review.beneficiary_id}
                  area={review.area}
                  phone={review.phone}
                  status={review.beneficiary_status}
                />
                <Household
                  label="Existing household"
                  name={review.matched_family_name}
                  id={review.matched_beneficiary_id}
                  area={review.matched_area}
                  phone={review.matched_phone}
                  status={review.matched_status}
                />
              </div>
              <p className="mt-4 text-sm text-ink-muted">
                Confirm marks the newly registered household as duplicate and excludes it from new
                assignments. Existing assignments and pickup history are preserved. Dismiss leaves
                both statuses unchanged.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button
                  disabled={!!pending || review.matched_status === "duplicate"}
                  onClick={() => void decide(review, "confirmed")}
                >
                  Confirm duplicate
                </Button>
                <Button
                  variant="secondary"
                  disabled={!!pending}
                  onClick={() => void decide(review, "dismissed")}
                >
                  Dismiss review
                </Button>
                {pending === review.review_id && <span role="status">Saving decision…</span>}
              </div>
              {review.matched_status === "duplicate" && (
                <p className="mt-2 text-sm text-ink-muted">
                  The existing household is already a duplicate. Confirm against the original
                  household instead.
                </p>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function Household({
  label,
  name,
  id,
  area,
  phone,
  status,
}: {
  label: string;
  name: string;
  id: string;
  area: string;
  phone: string | null;
  status: string;
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-surface p-4">
      <h2 className="text-sm font-semibold text-ink-muted">{label}</h2>
      <p className="mt-2 text-lg font-semibold break-words">{name}</p>
      <Badge tone={status === "active" ? "success" : "warning"}>{status}</Badge>
      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="font-semibold">Area</dt>
          <dd className="break-words">{area}</dd>
        </div>
        <div>
          <dt className="font-semibold">Phone</dt>
          <dd>{phone || "Not provided"}</dd>
        </div>
        <div>
          <dt className="font-semibold">Beneficiary UUID</dt>
          <dd className="break-all font-mono">{id}</dd>
        </div>
      </dl>
    </section>
  );
}
