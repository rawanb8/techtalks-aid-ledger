import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateDistributionPage from "../../app/(dashboard)/distributions/new/page";
import { ProtectedDistributionCreation } from "../../src/features/distributions/components/ProtectedDistributionCreation";
import { DistributionCreationProvider } from "../../src/features/distributions/distribution-creation-session";
import { createDistribution } from "../../src/features/distributions/distribution-write-api";
import { refreshDistributionReads } from "../../src/features/distributions/distribution-invalidation";
import { validateProtectedDistribution } from "../../src/features/distributions/distribution-validation";

const { replace, getSession, requireRouteAccess, onAuthStateChange } = vi.hoisted(() => ({
  replace: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  requireRouteAccess: vi.fn(),
}));
vi.mock("../../src/features/distributions/distribution-invalidation", () => ({
  refreshDistributionReads: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("../../src/lib/auth/server", () => ({ requireRouteAccess }));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({ auth: { getSession, onAuthStateChange } }),
}));
vi.mock("../../src/features/distributions/use-distribution-reads", () => ({
  useDistributionDetails: () => ({ status: "success", data: { name: "Updated round", distribution_date: "2024-02-29", status: "active" } }),
  useRoundBeneficiaries: () => ({ status: "success", data: { total: 3, pickupTotals: { completed: 1, pending: 2 } } }),
}));
vi.mock("../../src/features/distributions/distribution-write-api", () => ({
  createDistribution: vi.fn(),
}));

const create = vi.mocked(createDistribution);
const coordinator = "10000000-0000-4000-8000-000000000001";
const otherCoordinator = "10000000-0000-4000-8000-000000000002";
const attemptKey = "20000000-0000-4000-8000-000000000001";
const accessToken = "synthetic-coordinator-session";
const submissionOptions = { idempotencyKey: attemptKey, accessToken };
const roundId = "30000000-0000-4000-8000-000000000001";
const storageKey = `aidledger:distribution-create:pending:${coordinator}`;
const payload = { name: "Winter food", distribution_date: "2024-02-29", beneficiary_ids: [] };
const savedAttempt = JSON.stringify({ version: 1, actor: coordinator, key: attemptKey, payload });

function screenFor(id = coordinator) {
  return (
    <DistributionCreationProvider coordinatorId={id}>
      <ProtectedDistributionCreation coordinatorId={id} />
    </DistributionCreationProvider>
  );
}

function confirmed(status: 200 | 201): Awaited<ReturnType<typeof createDistribution>> {
  return {
    outcome: "confirmed",
    status,
    data: {
      round: {
        id: roundId,
        name: payload.name,
        distribution_date: payload.distribution_date,
        status: "planned",
      },
      added_count: 0,
      already_assigned_count: 0,
      rejected_count: 0,
      assignments: [],
      stats: { assigned: 0, completed: 0, pending: 0 },
      replayed: status === 200,
    },
  };
}

async function fillAndReview() {
  fireEvent.change(await screen.findByRole("textbox", { name: /round name/i }), {
    target: { value: "  Winter  food  " },
  });
  fireEvent.change(screen.getByLabelText(/distribution date/i), {
    target: { value: payload.distribution_date },
  });
  fireEvent.click(screen.getByRole("button", { name: "Review distribution" }));
  return screen.getByRole("button", { name: "Create empty round" });
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  getSession.mockResolvedValue({
    data: { session: { user: { id: coordinator }, access_token: accessToken } },
    error: null,
  });
  requireRouteAccess.mockResolvedValue({ userId: coordinator, role: "coordinator" });
  vi.spyOn(crypto, "randomUUID").mockReturnValue(attemptKey);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("protected distribution creation", () => {
  it("mounts the protected form through the coordinator-guarded route", async () => {
    render(
      <DistributionCreationProvider coordinatorId={coordinator}>
        {await CreateDistributionPage()}
      </DistributionCreationProvider>,
    );
    expect(requireRouteAccess).toHaveBeenCalledExactlyOnceWith("/distributions");
    await screen.findByRole("button", { name: "Review distribution" });
    expect(screen.getByText("Create a planned round, verify its stored details, then assign eligible households.")).toBeVisible();
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps invalid input in the form without calling API-05", async () => {
    render(screenFor());
    fireEvent.change(await screen.findByRole("textbox", { name: /round name/i }), {
      target: { value: "A" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review distribution" }));

    expect(screen.getByText("Use 2 to 150 characters for the round name.")).toBeVisible();
    expect(screen.getByText("Enter a distribution date.")).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    expect(crypto.randomUUID).not.toHaveBeenCalled();
  });

  it.each([201, 200] as const)(
    "displays the server receipt for HTTP %i without navigating",
    async (status) => {
      create.mockImplementationOnce(async () => {
        expect(sessionStorage.getItem(storageKey)).toBe(savedAttempt);
        expect(sessionStorage.length).toBe(1);
        return confirmed(status);
      });
      render(screenFor());
      const submit = await fillAndReview();
      expect(screen.getByText("The distribution date has already passed.")).toBeVisible();
      expect(create).not.toHaveBeenCalled();
      fireEvent.click(submit);

      await screen.findByRole("heading", { name: "Distribution round created" });
      expect(screen.getByText(roundId)).toBeVisible();
      expect(screen.getByRole("link", { name: "View stored round" })).toHaveAttribute(
        "href",
        `/distributions/${roundId}`,
      );
      expect(
        screen.getByText(status === 200 ? "Original creation confirmed" : "Creation confirmed"),
      ).toBeVisible();
      expect(create).toHaveBeenCalledExactlyOnceWith(payload, submissionOptions);
      expect(refreshDistributionReads).toHaveBeenCalledOnce();
      expect(crypto.randomUUID).toHaveBeenCalledOnce();
      expect(sessionStorage.getItem(storageKey)).toBeNull();
      expect(replace).not.toHaveBeenCalled();
      expect(screen.getByRole("link", { name: "Back to distributions" })).toHaveAttribute(
        "href",
        "/distributions",
      );
    },
  );

  it("locks immediately against rapid duplicate confirmation clicks", async () => {
    let finish!: (result: Awaited<ReturnType<typeof createDistribution>>) => void;
    create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(screenFor());
    const button = await fillAndReview();
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: "Create empty round" })).not.toBeInTheDocument();
    await act(async () => finish(confirmed(201)));
    expect(create).toHaveBeenCalledOnce();
  });

  it("preserves the raw draft after a definitive rejection and clears the pending marker", async () => {
    create.mockResolvedValueOnce({
      outcome: "rejected",
      status: 400,
      error: { code: "INVALID_INPUT", message: "Rejected." },
    });
    render(screenFor());
    fireEvent.click(await fillAndReview());
    await screen.findByText("Round creation was rejected");
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit round details" }));
    expect(screen.getByRole("textbox", { name: /round name/i })).toHaveValue("  Winter  food  ");
    expect(screen.getByLabelText(/distribution date/i)).toHaveValue(payload.distribution_date);
    expect(replace).not.toHaveBeenCalled();
  });

  it("retries an unknown outcome only on request, with the original key and payload", async () => {
    create.mockResolvedValueOnce({ outcome: "unknown" }).mockResolvedValueOnce(confirmed(200));
    render(screenFor());
    fireEvent.click(await fillAndReview());
    const retry = await screen.findByRole("button", { name: "Retry same creation" });
    expect(create).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(storageKey)).toBe(savedAttempt);
    expect(screen.queryByRole("button", { name: "Edit round details" })).not.toBeInTheDocument();
    fireEvent.click(retry);

    await screen.findByText("Original creation confirmed");
    expect(create.mock.calls).toEqual([
      [payload, submissionOptions],
      [payload, submissionOptions],
    ]);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
  });

  it.each([
    [401, "SIGN_IN_REQUIRED"],
    [403, "FORBIDDEN"],
    [429, "RATE_LIMITED"],
  ] as const)(
    "keeps the original creation unresolved after a retry returns HTTP %i",
    async (status, code) => {
      create
        .mockResolvedValueOnce({ outcome: "unknown" })
        .mockResolvedValueOnce({
          outcome: "rejected",
          status,
          error: { code, message: "Retry rejected." },
        })
        .mockResolvedValueOnce(confirmed(200));
      render(screenFor());
      fireEvent.click(await fillAndReview());
      fireEvent.click(await screen.findByRole("button", { name: "Retry same creation" }));
      expect(await screen.findByText("The original creation is still unresolved")).toBeVisible();
      expect(sessionStorage.getItem(storageKey)).toBe(savedAttempt);
      expect(screen.queryByRole("button", { name: "Create empty round" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Edit round details" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Retry same creation" }));

      expect(await screen.findByText("Original creation confirmed")).toBeVisible();
      expect(create.mock.calls).toEqual([
        [payload, submissionOptions],
        [payload, submissionOptions],
        [payload, submissionOptions],
      ]);
      expect(crypto.randomUUID).toHaveBeenCalledOnce();
      expect(sessionStorage.getItem(storageKey)).toBeNull();
    },
  );

  it.each(["session", "storage"] as const)(
    "recovers the original snapshot after a temporary %s failure",
    async (failure) => {
      create.mockResolvedValueOnce({ outcome: "unknown" }).mockResolvedValueOnce(confirmed(200));
      render(screenFor());
      fireEvent.click(await fillAndReview());
      const retry = await screen.findByRole("button", { name: "Retry same creation" });
      if (failure === "session") {
        getSession.mockResolvedValueOnce({
          data: {
            session: { user: { id: otherCoordinator }, access_token: "synthetic-other-session" },
          },
          error: null,
        });
      } else {
        vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
          throw new DOMException("Temporarily blocked", "SecurityError");
        });
      }
      fireEvent.click(retry);
      expect(await screen.findByText("The original creation is still unresolved")).toBeVisible();
      expect(create).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem(storageKey)).toBe(savedAttempt);
      fireEvent.click(screen.getByRole("button", { name: "Retry same creation" }));

      expect(await screen.findByText("Original creation confirmed")).toBeVisible();
      expect(create.mock.calls).toEqual([
        [payload, submissionOptions],
        [payload, submissionOptions],
      ]);
      expect(crypto.randomUUID).toHaveBeenCalledTimes(1);
    },
  );

  it("restores the original attempt after reload and recovers its committed round", async () => {
    create.mockResolvedValueOnce({ outcome: "unknown" }).mockResolvedValueOnce(confirmed(200));
    const view = render(screenFor());
    fireEvent.click(await fillAndReview());
    await screen.findByRole("button", { name: "Retry same creation" });
    view.unmount();
    render(screenFor());
    const retry = await screen.findByRole("button", { name: "Retry same creation" });
    expect(create).toHaveBeenCalledOnce();
    act(() => { retry.click(); retry.click(); });
    await screen.findByText("Original creation confirmed");
    expect(create.mock.calls).toEqual([[payload, submissionOptions], [payload, submissionOptions]]);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(screen.getByText("Assigned 3, Completed 1, Pending 2")).toBeVisible();
    expect(screen.getByRole("link", { name: "Continue to assignment" })).toHaveAttribute("href", `/distributions/${roundId}/assign`);
  });

  it.each(["not-json", attemptKey, savedAttempt.replace(coordinator, otherCoordinator)])("blocks malformed, legacy and foreign-owner restored context (%#)", async (stored) => {
    sessionStorage.setItem(storageKey, stored);
    render(screenFor());
    expect(await screen.findByText(/reconcile it against stored rounds/i)).toBeVisible();
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps the original attempt when the creation view remounts within the same coordinator session", async () => {
    function dashboard(showCreation: boolean) {
      return (
        <DistributionCreationProvider coordinatorId={coordinator}>
          {showCreation ? <ProtectedDistributionCreation coordinatorId={coordinator} /> : null}
        </DistributionCreationProvider>
      );
    }
    create.mockResolvedValueOnce({ outcome: "unknown" }).mockResolvedValueOnce(confirmed(200));
    const view = render(dashboard(true));
    fireEvent.click(await fillAndReview());
    await screen.findByRole("button", { name: "Retry same creation" });
    view.rerender(dashboard(false));
    view.rerender(dashboard(true));
    fireEvent.click(screen.getByRole("button", { name: "Retry same creation" }));

    await screen.findByText("Original creation confirmed");
    expect(create.mock.calls[1]).toEqual([payload, submissionOptions]);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
  });

  it.each([null, roundId, "malformed-marker"])(
    "refuses to retry when the pending marker changes to %s",
    async (marker) => {
      create.mockResolvedValueOnce({ outcome: "unknown" });
      render(screenFor());
      fireEvent.click(await fillAndReview());
      const retry = await screen.findByRole("button", { name: "Retry same creation" });
      if (marker === null) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, marker);
      fireEvent.click(retry);

      expect(await screen.findByText(/reconcile it against stored rounds/i)).toBeVisible();
      expect(create).toHaveBeenCalledOnce();
      expect(crypto.randomUUID).toHaveBeenCalledOnce();
      expect(sessionStorage.getItem(storageKey)).toBe(marker);
    },
  );

  it("isolates an unresolved attempt from a different coordinator", async () => {
    create.mockResolvedValueOnce({ outcome: "unknown" });
    const view = render(screenFor());
    fireEvent.click(await fillAndReview());
    await screen.findByRole("button", { name: "Retry same creation" });
    getSession.mockResolvedValue({
      data: { session: { user: { id: otherCoordinator } } },
      error: null,
    });
    view.rerender(screenFor(otherCoordinator));

    expect(await screen.findByRole("textbox", { name: /round name/i })).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Retry same creation" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem(storageKey)).toBe(savedAttempt);
    expect(create).toHaveBeenCalledOnce();
  });

  it("clears the recovery envelope on sign-out and hides the pending attempt", async () => {
    create.mockResolvedValueOnce({ outcome: "unknown" });
    render(screenFor());
    fireEvent.click(await fillAndReview());
    await screen.findByRole("button", { name: "Retry same creation" });
    act(() => onAuthStateChange.mock.calls[0][0]("SIGNED_OUT", null));
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry same creation" })).not.toBeInTheDocument();
  });

  it("blocks a stale route if the authenticated browser user has changed", async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { id: otherCoordinator } } },
      error: null,
    });
    render(screenFor());
    fireEvent.click(await fillAndReview());
    expect(await screen.findByText(/coordinator session could not be verified/i)).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  });

  it.each(["throws", "does not persist"])(
    "blocks submission when writing the marker %s",
    async (failure) => {
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        if (failure === "throws") throw new DOMException("Disabled", "QuotaExceededError");
      });
      render(screenFor());
      fireEvent.click(await fillAndReview());
      expect(await screen.findByText(/could not be saved or checked/i)).toBeVisible();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it("blocks creation when the pending marker cannot be read", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Disabled", "SecurityError");
    });
    render(screenFor());
    expect(await screen.findByText(/could not be saved or checked/i)).toBeVisible();
    expect(create).not.toHaveBeenCalled();
  });

  it("shows a confirmed receipt but blocks another round when marker cleanup fails", async () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("Disabled", "SecurityError");
    });
    create.mockResolvedValueOnce(confirmed(201));
    render(screenFor());
    fireEvent.click(await fillAndReview());
    expect(await screen.findByText(roundId)).toBeVisible();
    expect(screen.getByText(/pending marker could not be cleared/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create another round" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem(storageKey)).toBe(savedAttempt);
  });

  it("requires reconciliation when the API reports that the key was already used", async () => {
    create.mockResolvedValueOnce({
      outcome: "rejected",
      status: 409,
      error: { code: "IDEMPOTENCY_KEY_REUSED", message: "Already used." },
    });
    render(screenFor());
    fireEvent.click(await fillAndReview());
    expect(await screen.findByText(/reconcile the earlier request/i)).toBeVisible();
    expect(sessionStorage.getItem(storageKey)).toBe(savedAttempt);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
  });

  it.each(["Winter\tfood", "A \u00a0", `${" ".repeat(999)}AB`])(
    "rejects round names outside the API-05 rules: %j",
    (name) => {
      expect(validateProtectedDistribution({ name, distribution_date: "2026-12-10" }).valid).toBe(
        false,
      );
    },
  );

  it("rejects impossible dates while accepting past calendar dates", () => {
    expect(
      validateProtectedDistribution({ name: "Winter aid", distribution_date: "2025-02-29" }).valid,
    ).toBe(false);
    expect(
      validateProtectedDistribution({ name: "Winter aid", distribution_date: "2000-02-29" }).valid,
    ).toBe(true);
  });
});
