"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ActionLink } from "../../components/ui/ActionLink";
import { Alert } from "../../components/ui/Alert";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Input } from "../../components/ui/form/Input";
import { LoadingState } from "../../components/ui/LoadingState";
import { PageHeader } from "../../components/ui/PageHeader";
import { ROUTES } from "../../config/routes";
import { changeHouseholdStatus } from "./lifecycle-api";
import { refreshDistributionReads } from "../distributions/distribution-invalidation";
import { takeDirectorySearchHint } from "./BeneficiaryDirectoryLink";
import { readBeneficiaries, searchBeneficiaries, type DirectoryBeneficiary } from "./directory-api";
import { householdQrErrors, retrieveHouseholdQr } from "./household-qr-api";
import { PickupQrCard } from "../pickups/PickupQrCard";

export function BeneficiaryDirectory({ coordinatorId }: { coordinatorId?: string } = {}) {
  const [selection, setSelection] = useState<string>();
  const [statusBusy, setStatusBusy] = useState(false);
  const statusLock = useRef(false);
  const [statusNotice, setStatusNotice] = useState<{ success: boolean; text: string }>();
  const [qrCard, setQrCard] = useState<{ id: string; token: string }>();
  const [qrBusy, setQrBusy] = useState(false);
  const [qrLoadingId, setQrLoadingId] = useState<string>();
  const [qrError, setQrError] = useState<{ id: string; message: string }>();
  const qrGeneration = useRef(0);
  const [records, setRecords] = useState<DirectoryBeneficiary[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const cancelReads = useCallback(() => {
    generation.current++;
  }, []);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    qrGeneration.current++;
    setQrCard(undefined);
    setQrError(undefined);
    setQrBusy(false);
    setQrLoadingId(undefined);
    setLoading(true);
    setError(false);
    setRecords([]);
    try {
      const data = await readBeneficiaries(Boolean(coordinatorId));
      if (current === generation.current) setRecords(data);
    } catch {
      if (current === generation.current) setError(true);
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [coordinatorId]);

  useEffect(() => {
    const hint = takeDirectorySearchHint();
    // A navigation from the retained registration form may supply a new one-use hint.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (hint) setSearch(hint);
    void refresh();
    // Also runs when Next restores this page from its Activity navigation cache.
    return cancelReads;
  }, [refresh, cancelReads]);

  async function updateStatus(record: DirectoryBeneficiary) {
    if (!coordinatorId || statusLock.current || record.status === "duplicate") return;
    const target = record.status === "active" ? "inactive" : "active";
    statusLock.current = true;
    setStatusBusy(true);
    setStatusNotice(undefined);
    try {
      const failure = await changeHouseholdStatus(coordinatorId, {
        beneficiary_id: record.id,
        status: target,
      });
      setSelection(undefined);
      setStatusNotice(
        failure
          ? { success: false, text: failure }
          : {
              success: true,
              text: target === "active" ? "Household reactivated." : "Household deactivated.",
            },
      );
      refreshDistributionReads();
      await refresh();
    } finally {
      setStatusBusy(false);
      statusLock.current = false;
    }
  }

  async function viewQr(id: string) {
    if (!coordinatorId || qrBusy) return;
    const current = ++qrGeneration.current;
    setQrCard(undefined);
    setQrError(undefined);
    setQrBusy(true);
    setQrLoadingId(id);
    const result = await retrieveHouseholdQr(coordinatorId, id);
    if (current !== qrGeneration.current) return;
    setQrBusy(false);
    setQrLoadingId(undefined);
    if (result.kind === "card") setQrCard({ id, token: result.card.qrToken });
    else
      setQrError({
        id,
        message:
          result.kind === "rejected"
            ? householdQrErrors[result.code][1]
            : "Could not confirm QR card access. Try again later.",
      });
  }

  const matches = searchBeneficiaries(records, search).filter(
    (record) => status === "all" || record.status === status,
  );
  return (
    <>
      <PageHeader
        title="Beneficiaries"
        kicker="Household registry"
        description="Search authorized household records by family name or full beneficiary UUID."
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionLink href={ROUTES.registerHousehold} variant="secondary">
              Recover my registration receipt
            </ActionLink>
            <ActionLink href={ROUTES.registerHousehold} arrow>
              Register beneficiary
            </ActionLink>
          </div>
        }
      />
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="beneficiary-search" className="mb-2 block text-sm font-semibold">
            Search beneficiaries
          </label>
          <Input
            id="beneficiary-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Family name or full UUID"
          />
        </div>
        <div className="w-full sm:w-auto">
          <label htmlFor="beneficiary-status" className="mb-2 block text-sm font-semibold">
            Household status
          </label>
          <select
            id="beneficiary-status"
            className="min-h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="duplicate">Duplicate</option>
          </select>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            setSelection(undefined);
            void refresh();
          }}
          disabled={loading || statusBusy}
        >
          Refresh beneficiaries
        </Button>
      </div>
      <p className="mb-5 text-sm text-ink-muted">
        A similar family name alone does not prove that a particular registration succeeded. Compare
        the household details and saved UUID where available before starting another registration.
      </p>
      {statusNotice && (
        <div className="mb-4">
          <Alert tone={statusNotice.success ? "success" : "danger"} title="Household status">
            {statusNotice.text}
          </Alert>
        </div>
      )}
      {loading ? (
        <LoadingState layout="content" />
      ) : error ? (
        <Alert tone="danger" title="Could not load beneficiaries">
          Please refresh and try again.
        </Alert>
      ) : records.length === 0 ? (
        <EmptyState
          icon="households"
          title="No beneficiaries yet"
          description="Registered households will appear here."
        />
      ) : matches.length === 0 ? (
        <EmptyState
          icon="search"
          title="No matching beneficiaries"
          description="Try another name or UUID, or change the status filter."
        />
      ) : (
        <section aria-label="Beneficiary records" className="grid gap-4 lg:grid-cols-2">
          {matches.map((record) => (
            <Card key={record.id} className="min-w-0">
              <h2 className="mb-2 text-lg font-semibold break-words">{record.family_name}</h2>
              <Badge
                tone={
                  record.status === "active"
                    ? "success"
                    : record.status === "duplicate"
                      ? "warning"
                      : "neutral"
                }
              >
                {record.status}
              </Badge>
              <dl className="mt-3 space-y-2 text-sm">
                <div>
                  <dt className="font-semibold">Area</dt>
                  <dd className="break-words">{record.area}</dd>
                </div>
                {coordinatorId && (
                  <div>
                    <dt className="font-semibold">Phone</dt>
                    <dd>{record.phone || "Not provided"}</dd>
                  </div>
                )}
                <div>
                  <dt className="font-semibold">Beneficiary UUID</dt>
                  <dd className="break-all font-mono">{record.id}</dd>
                </div>
              </dl>
              {coordinatorId && (
                <div className="mt-4 space-y-2">
                  <Button
                    variant="secondary"
                    disabled={qrBusy}
                    onClick={() => void viewQr(record.id)}
                  >
                    {qrLoadingId === record.id ? "Loading QR card..." : "View QR card"}
                  </Button>
                  {qrCard?.id === record.id && <PickupQrCard token={qrCard.token} />}
                  {qrError?.id === record.id && <p role="alert">{qrError.message}</p>}
                </div>
              )}
              {coordinatorId && record.status !== "duplicate" && (
                <div className="mt-4">
                  {selection === record.id ? (
                    <div
                      role="group"
                      aria-label={`Change status for ${record.family_name}`}
                      className="space-y-2"
                    >
                      <p className="text-sm text-ink-muted">
                        {record.status === "active"
                          ? "Deactivation blocks new assignments and pickup eligibility. Existing pickup history is kept."
                          : "Reactivation restores assignment eligibility. Existing pickup history is kept."}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button disabled={statusBusy} onClick={() => void updateStatus(record)}>
                          {statusBusy
                            ? "Saving..."
                            : record.status === "active"
                              ? "Confirm deactivation"
                              : "Confirm reactivation"}
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={statusBusy}
                          onClick={() => setSelection(undefined)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      disabled={statusBusy}
                      onClick={() => setSelection(record.id)}
                    >
                      {record.status === "active" ? "Deactivate household" : "Reactivate household"}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          ))}
        </section>
      )}
    </>
  );
}
