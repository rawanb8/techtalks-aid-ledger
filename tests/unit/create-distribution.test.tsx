import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CreationController,
  CreationFailure,
  createCreationTransport,
  type CreationTransport,
} from "../../src/features/distributions/create-distribution";
import type { CreateReceipt } from "../../supabase/functions/_shared/distribution-creation";
import {
  DistributionSessionProvider,
  useDistributionSession,
} from "../../src/features/distributions/distribution-session";
import { DistributionCreation } from "../../src/features/distributions/components/DistributionCreation";
import {
  refreshDistributionReads,
  subscribeDistributionRefresh,
} from "../../src/features/distributions/distribution-invalidation";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/distributions/new",
  useSearchParams: () => new URLSearchParams(),
}));
const actor = "10000000-0000-4000-8000-000000000001";
const id = "20000000-0000-4000-8000-000000000001";
const input = { name: "Winter aid", distribution_date: "2026-12-10", beneficiary_ids: [id] };
const receipt: CreateReceipt = {
  round: { id, name: input.name, distribution_date: input.distribution_date, status: "planned" },
  added_count: 0,
  already_assigned_count: 0,
  rejected_count: 0,
  assignments: [],
  stats: { assigned: 0, completed: 0, pending: 0 },
  replayed: false,
};
const unknown = () =>
  new CreationFailure(
    { code: "SERVICE_UNAVAILABLE", message: "Uncertain outcome. Reconcile the original request." },
    true,
  );
function setup() {
  const transport = {
    actor: vi.fn().mockResolvedValue(actor),
    submit: vi.fn<CreationTransport["submit"]>().mockResolvedValue(receipt),
  };
  const controller = new CreationController(transport);
  return { transport, controller };
}
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});
describe("creation attempt lifecycle", () => {
  it("stores only an actor-scoped opaque key before dispatch and clears it on success", async () => {
    const { transport, controller } = setup();
    await controller.initialize();
    transport.submit.mockImplementation(async (_actor, key) => {
      expect(sessionStorage.getItem(`aidledger:pending-create:${actor}`)).toBe(key);
      expect(sessionStorage.length).toBe(1);
      expect(sessionStorage.getItem(`aidledger:pending-create:${actor}`)).not.toContain(input.name);
      return receipt;
    });
    await controller.submit(input);
    expect(controller.snapshot()).toMatchObject({ status: "success", receipt });
    expect(sessionStorage.length).toBe(0);
  });
  it("prevents concurrent submission and preserves exact key/input across network uncertainty and retries", async () => {
    const { transport, controller } = setup();
    await controller.initialize();
    let reject!: (error: Error) => void;
    transport.submit.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    const pending = controller.submit(input);
    expect(controller.snapshot().status).toBe("submitting");
    await controller.submit(input);
    expect(transport.submit).toHaveBeenCalledTimes(1);
    reject(unknown());
    await pending;
    expect(controller.snapshot().status).toBe("uncertain");
    const key = transport.submit.mock.calls[0][1];
    await controller.submit({ ...input, name: "Changed" });
    expect(transport.submit).toHaveBeenCalledTimes(1);
    transport.submit.mockResolvedValueOnce({ ...receipt, replayed: true });
    await controller.retry();
    expect(transport.submit.mock.calls[1]).toEqual([actor, key, input]);
    expect(controller.snapshot()).toMatchObject({ status: "success", receipt: { replayed: true } });
  });
  it("does not clear an earlier uncertain attempt when a subsequent retry is rate limited or unauthorized", async () => {
    const { transport, controller } = setup();
    await controller.initialize();
    transport.submit
      .mockRejectedValueOnce(unknown())
      .mockRejectedValueOnce(
        new CreationFailure({ code: "SIGN_IN_REQUIRED", message: "Sign in again." }),
      );
    await controller.submit(input);
    await controller.retry();
    expect(controller.snapshot().status).toBe("uncertain");
    expect(sessionStorage.length).toBe(1);
  });
  it.each(["INVALID_INPUT", "FORBIDDEN", "HOUSEHOLDS_NOT_ELIGIBLE", "RATE_LIMITED"] as const)(
    "clears a known terminal first attempt (%s)",
    async (code) => {
      const { transport, controller } = setup();
      await controller.initialize();
      transport.submit.mockRejectedValueOnce(
        new CreationFailure({ code, message: "Review and retry." }),
      );
      await controller.submit(input);
      expect(controller.snapshot().status).toBe("error");
      expect(sessionStorage.length).toBe(0);
      await controller.submit(input);
      expect(transport.submit.mock.calls[0][1]).not.toBe(transport.submit.mock.calls[1][1]);
    },
  );
  it("blocks a refreshed tab with a pending marker until explicit reconciliation", async () => {
    sessionStorage.setItem(`aidledger:pending-create:${actor}`, crypto.randomUUID());
    const { controller, transport } = setup();
    await controller.initialize();
    expect(controller.snapshot().status).toBe("recovery");
    await controller.submit(input);
    expect(transport.submit).not.toHaveBeenCalled();
    controller.confirmReconciled();
    await controller.submit(input);
    expect(transport.submit).toHaveBeenCalledOnce();
  });
  it("does not use a different coordinator's marker", async () => {
    sessionStorage.setItem("aidledger:pending-create:another-actor", crypto.randomUUID());
    const { controller } = setup();
    await controller.initialize();
    expect(controller.snapshot().status).toBe("ready");
  });
  it("fails before dispatch if storage is unavailable", async () => {
    const transport = setup().transport;
    const controller = new CreationController(
      transport,
      () =>
        ({
          getItem: () => null,
          setItem: () => {
            throw new Error("disabled");
          },
        }) as unknown as Storage,
    );
    await controller.initialize();
    await controller.submit(input);
    expect(transport.submit).not.toHaveBeenCalled();
    expect(controller.snapshot()).toMatchObject({ status: "error" });
  });
  it("cannot overwrite an unreadable pending marker and recovers only after reading it", async () => {
    const { transport } = setup();
    let unreadable = true;
    const setItem = vi.fn();
    const controller = new CreationController(
      transport,
      () =>
        ({
          getItem: () => {
            if (unreadable) throw new Error("Storage unavailable");
            return id;
          },
          setItem,
        }) as unknown as Storage,
    );
    await controller.initialize();
    await controller.submit(input);
    expect(transport.submit).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    unreadable = false;
    await controller.submit(input);
    expect(controller.snapshot().status).toBe("recovery");
    expect(transport.submit).not.toHaveBeenCalled();
  });
});
describe("browser protected transport", () => {
  const getUser = vi.fn();
  const getSession = vi.fn().mockResolvedValue({
    data: { session: { user: { id: actor }, access_token: "test-access-token" } },
    error: null,
  });
  const invoke = vi.fn();
  const client = { auth: { getUser, getSession }, functions: { invoke } };
  const transport = createCreationTransport(
    () =>
      client as unknown as ReturnType<
        typeof import("../../src/lib/supabase/browser").getSupabaseBrowserClient
      >,
  );
  it.each([201, 200])(
    "accepts verified creation/replay HTTP %i through the Supabase client",
    async (status) => {
      getUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
      invoke.mockResolvedValue({
        data: { success: true, data: { ...receipt, replayed: status === 200 } },
        error: null,
        response: { status },
      });
      expect((await transport.submit(actor, id, input)).replayed).toBe(status === 200);
      expect(invoke).toHaveBeenCalledWith("create-distribution", {
        body: input,
        headers: { "Idempotency-Key": id, Authorization: "Bearer test-access-token" },
      });
    },
  );
  it("does not submit after the signed-in account changes", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "other" } }, error: null });
    await expect(transport.submit(actor, id, input)).rejects.toMatchObject({
      error: { code: "SIGN_IN_REQUIRED" },
    });
    expect(invoke).not.toHaveBeenCalled();
  });
  it("treats transport failure and invalid success as uncertain", async () => {
    getUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
    invoke.mockRejectedValueOnce(new Error("lost response"));
    await expect(transport.submit(actor, id, input)).rejects.toMatchObject({ uncertain: true });
    invoke.mockResolvedValueOnce({
      data: { success: true, data: { ...receipt, stats: {} } },
      error: null,
      response: { status: 201 },
    });
    await expect(transport.submit(actor, id, input)).rejects.toMatchObject({ uncertain: true });
  });
  it("sanitizes a known authorization envelope", async () => {
    getUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
    invoke.mockResolvedValueOnce({
      data: null,
      error: {
        context: Response.json(
          { success: false, error: { code: "FORBIDDEN", message: "private SQL" } },
          { status: 403 },
        ),
      },
    });
    await expect(transport.submit(actor, id, input)).rejects.toMatchObject({
      uncertain: false,
      error: { code: "FORBIDDEN", message: "Only coordinators can create rounds." },
    });
  });
});

function Draft() {
  const { dispatch } = useDistributionSession();
  return (
    <button
      onClick={() =>
        dispatch({
          type: "draft",
          draft: {
            fields: { name: input.name, distribution_date: input.distribution_date },
            selectedIds: [],
          },
        })
      }
    >
      Load draft
    </button>
  );
}
function renderReview(controller: CreationController) {
  render(
    <DistributionSessionProvider live creationController={controller}>
      <Draft />
      <DistributionCreation step="review" />
    </DistributionSessionProvider>,
  );
  fireEvent.click(screen.getByText("Load draft"));
}
describe("protected creation UI", () => {
  it("disables submission in flight, navigates to the real ID and invalidates authoritative reads", async () => {
    const { controller, transport } = setup();
    let resolve!: (receipt: CreateReceipt) => void;
    transport.submit.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const refresh = vi.fn();
    const unsubscribe = subscribeDistributionRefresh(refresh);
    renderReview(controller);
    const submit = await screen.findByRole("button", { name: "Create distribution round" });
    fireEvent.click(submit);
    expect(screen.getByRole("button", { name: /Creating distribution round/ })).toBeDisabled();
    expect(transport.submit).toHaveBeenCalledOnce();
    await act(async () => resolve(receipt));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/distributions/${id}`));
    expect(refresh).toHaveBeenCalledOnce();
    unsubscribe();
  });
  it("offers explicit original-key reconciliation and handles a replay", async () => {
    const { controller, transport } = setup();
    transport.submit
      .mockRejectedValueOnce(unknown())
      .mockResolvedValueOnce({ ...receipt, replayed: true });
    renderReview(controller);
    fireEvent.click(await screen.findByRole("button", { name: "Create distribution round" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry original request" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/distributions/${id}`));
    expect(transport.submit.mock.calls[0]).toEqual(transport.submit.mock.calls[1]);
  });
  it("retains the draft and displays actionable authorization failure", async () => {
    const { controller, transport } = setup();
    transport.submit.mockRejectedValueOnce(
      new CreationFailure({ code: "FORBIDDEN", message: "Only coordinators can create rounds." }),
    );
    renderReview(controller);
    fireEvent.click(await screen.findByRole("button", { name: "Create distribution round" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only coordinators");
    expect(screen.getByText(input.name, { selector: "dd" })).toBeVisible();
    expect(router.replace).not.toHaveBeenCalled();
  });
  it("requires confirmation after refresh and never persists personal fields", async () => {
    sessionStorage.setItem(`aidledger:pending-create:${actor}`, id);
    const { controller, transport } = setup();
    renderReview(controller);
    const start = await screen.findByRole("button", { name: "Start a new creation after review" });
    expect(start).toBeDisabled();
    expect(screen.getByRole("link", { name: "Review existing rounds" })).toHaveAttribute(
      "href",
      "/distributions",
    );
    expect(
      screen.queryByRole("button", { name: "Retry original request" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(start);
    expect(await screen.findByRole("button", { name: "Create distribution round" })).toBeEnabled();
    expect(transport.submit).not.toHaveBeenCalled();
  });
});

it("notifies authoritative read subscribers without applying historical receipt counts", () => {
  const listener = vi.fn();
  const unsubscribe = subscribeDistributionRefresh(listener);
  refreshDistributionReads();
  expect(listener).toHaveBeenCalledOnce();
  unsubscribe();
  refreshDistributionReads();
  expect(listener).toHaveBeenCalledOnce();
});
