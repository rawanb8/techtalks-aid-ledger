import { getSupabaseBrowserClient } from "../../lib/supabase/browser";
import {
  creationErrorCodes,
  isRecord,
  parseCreationInput,
  parseCreateReceipt,
  type CreateReceipt,
  type CreationError,
  type CreateDistributionRequest,
} from "../../../supabase/functions/_shared/distribution-creation";
export type {
  CreateDistributionRequest,
  CreateReceipt,
  CreateDistributionResponse,
} from "../../../supabase/functions/_shared/distribution-creation";

export class CreationFailure extends Error {
  constructor(
    public readonly error: CreationError,
    public readonly uncertain = false,
  ) {
    super(error.message);
  }
}
const unknownOutcome = () =>
  new CreationFailure(
    {
      code: "SERVICE_UNAVAILABLE",
      message: "The outcome is uncertain. Retry the original request to reconcile it safely.",
    },
    true,
  );
export function createCreationTransport(getClient = getSupabaseBrowserClient) {
  return {
    async actor() {
      const { data, error } = await getClient().auth.getUser();
      if (error || !data.user)
        throw new CreationFailure({
          code: "SIGN_IN_REQUIRED",
          message: "Sign in again to create a round.",
        });
      return data.user.id;
    },
    async submit(
      actor: string,
      key: string,
      input: CreateDistributionRequest,
    ): Promise<CreateReceipt> {
      if ((await this.actor()) !== actor)
        throw new CreationFailure({
          code: "SIGN_IN_REQUIRED",
          message:
            "The signed-in account changed. Return to your original coordinator account to reconcile.",
        });
      let data: unknown;
      let status: number | undefined;
      try {
        const session = await getClient().auth.getSession();
        if (
          session.error ||
          session.data.session?.user.id !== actor ||
          !session.data.session.access_token
        )
          throw new CreationFailure({
            code: "SIGN_IN_REQUIRED",
            message: "Return to your original coordinator account to reconcile this request.",
          });
        const result = await getClient().functions.invoke("create-distribution", {
          body: input,
          headers: {
            "Idempotency-Key": key,
            Authorization: `Bearer ${session.data.session.access_token}`,
          },
        });
        data = result.data;
        if (result.error) {
          const context = result.error.context;
          if (!(context instanceof Response)) throw unknownOutcome();
          status = context.status;
          data = await context.json();
        } else status = result.response?.status;
      } catch (error) {
        if (error instanceof CreationFailure) throw error;
        throw unknownOutcome();
      }
      if (isRecord(data) && data.success === true && (status === 200 || status === 201)) {
        const receipt = parseCreateReceipt(data.data);
        if (receipt && receipt.replayed === (status === 200)) return receipt;
      }
      if (
        isRecord(data) &&
        data.success === false &&
        isRecord(data.error) &&
        creationErrorCodes.includes(data.error.code as CreationError["code"])
      ) {
        const code = data.error.code as CreationError["code"];
        const errorStatuses: Record<CreationError["code"], number> = {
          INVALID_INPUT: 400,
          SIGN_IN_REQUIRED: 401,
          FORBIDDEN: 403,
          METHOD_NOT_ALLOWED: 405,
          HOUSEHOLDS_NOT_ELIGIBLE: 409,
          IDEMPOTENCY_KEY_REUSED: 409,
          PAYLOAD_TOO_LARGE: 413,
          RATE_LIMITED: 429,
          INTERNAL: 500,
          SERVICE_UNAVAILABLE: 503,
        };
        // A mismatched envelope is not proof that the transaction was rejected.
        if (status !== errorStatuses[code]) throw unknownOutcome();
        // Messages are local; never render arbitrary upstream diagnostics.
        const messages: Record<CreationError["code"], string> = {
          INVALID_INPUT: "Review the name, date and selected households.",
          SIGN_IN_REQUIRED: "Your session expired. Sign in again.",
          FORBIDDEN: "Only coordinators can create rounds.",
          METHOD_NOT_ALLOWED: "Creation is unavailable. Contact your administrator.",
          HOUSEHOLDS_NOT_ELIGIBLE:
            "Some selected households are no longer eligible. Review your selection.",
          IDEMPOTENCY_KEY_REUSED:
            "This key belongs to different input. Review existing rounds before starting a new creation.",
          PAYLOAD_TOO_LARGE: "Reduce the household selection and try again.",
          RATE_LIMITED: "Too many requests. Wait before retrying.",
          INTERNAL: "The outcome could not be verified. Reconcile the original request.",
          SERVICE_UNAVAILABLE: "The service is unavailable. Reconcile the original request.",
        };
        throw new CreationFailure(
          { code, message: messages[code] },
          (status ?? 500) >= 500 ||
            code === "INTERNAL" ||
            code === "SERVICE_UNAVAILABLE" ||
            code === "IDEMPOTENCY_KEY_REUSED",
        );
      }
      throw unknownOutcome();
    },
  };
}
export type CreationTransport = ReturnType<typeof createCreationTransport>;
export type CreationState = {
  status: "loading" | "ready" | "submitting" | "uncertain" | "recovery" | "error" | "success";
  message?: string;
  receipt?: CreateReceipt;
};

/** Lives in the coordinator layout, so route changes cannot lose an uncertain attempt. */
export class CreationController {
  private state: CreationState = { status: "loading" };
  private listeners = new Set<() => void>();
  private actor?: string;
  private attempt?: { key: string; input: Required<CreateDistributionRequest>; uncertain: boolean };
  private initializing?: Promise<void>;
  private initialized = false;
  constructor(
    private transport: CreationTransport = createCreationTransport(),
    private storage: () => Storage = () => window.sessionStorage,
  ) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.state;
  private set(state: CreationState) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
  private marker() {
    return `aidledger:pending-create:${this.actor}`;
  }
  initialize = () => (this.initializing ??= this.load());
  private async load() {
    try {
      this.actor = await this.transport.actor();
      const marker = this.storage().getItem(this.marker());
      this.initialized = true;
      this.set(
        marker
          ? {
              status: "recovery",
              message:
                "An earlier creation may have completed. Review authoritative rounds before confirming a deliberately new creation. Its original input is no longer available in this tab.",
            }
          : { status: "ready" },
      );
    } catch {
      this.set({
        status: "error",
        message: "Sign in and enable session storage before creating a round.",
      });
      this.initializing = undefined;
    }
  }
  async submit(input: CreateDistributionRequest) {
    if (!this.initialized) await this.initialize();
    if (
      !this.initialized ||
      !this.actor ||
      ["loading", "submitting", "recovery", "success"].includes(this.state.status)
    )
      return;
    const canonical = parseCreationInput(input);
    if (!canonical) {
      this.set({ status: "error", message: "Review the name, date and household selection." });
      return;
    }
    if (this.attempt && JSON.stringify(this.attempt.input) !== JSON.stringify(canonical)) {
      this.set({
        status: "uncertain",
        message:
          "The input changed. Retry the original request or review existing rounds before starting a new creation.",
      });
      return;
    }
    this.attempt ??= { key: crypto.randomUUID(), input: canonical, uncertain: false };
    const attempt = this.attempt;
    try {
      // Persist only an opaque UUID before dispatch. Storage failure prevents dispatch.
      const storage = this.storage();
      const pendingKey = storage.getItem(this.marker());
      if (pendingKey !== null && pendingKey !== attempt.key) {
        this.set({
          status: "recovery",
          message: "An earlier creation is unresolved. Reconcile it before starting another.",
        });
        return;
      }
      if (attempt.uncertain && pendingKey !== attempt.key) {
        this.set({
          status: "recovery",
          message: "The pending request marker changed. Reconcile the earlier creation first.",
        });
        return;
      }
      storage.setItem(this.marker(), attempt.key);
      if (storage.getItem(this.marker()) !== attempt.key) throw new Error("Marker not persisted");
    } catch {
      if (!attempt.uncertain) this.attempt = undefined;
      this.set({
        status: attempt.uncertain ? "uncertain" : "error",
        message: "Enable session storage to preserve safe retry information.",
      });
      return;
    }
    this.set({
      status: "submitting",
      message: "Creating distribution round. Keep this page open.",
    });
    try {
      const receipt = await this.transport.submit(this.actor, attempt.key, attempt.input);
      // A storage failure cannot turn a known commit into a failed transaction.
      try {
        this.storage().removeItem(this.marker());
      } catch {
        /* Recovery marker may remain. */
      }
      this.attempt = undefined;
      this.set({ status: "success", receipt });
    } catch (error) {
      const failure = error instanceof CreationFailure ? error : unknownOutcome();
      attempt.uncertain ||= failure.uncertain;
      if (attempt.uncertain) this.set({ status: "uncertain", message: failure.message });
      else {
        try {
          this.storage().removeItem(this.marker());
        } catch {
          /* Fail closed on next initialization. */
        }
        this.attempt = undefined;
        this.set({ status: "error", message: failure.message });
      }
    }
  }
  retry = () => (this.attempt ? this.submit(this.attempt.input) : Promise.resolve());
  /** Only called from an explicit confirmation after reviewing live rounds. */
  confirmReconciled = () => {
    if (["submitting", "loading"].includes(this.state.status)) return;
    try {
      this.storage().removeItem(this.marker());
    } catch {
      this.set({
        status: "recovery",
        message: "Session storage is unavailable. Restore it before starting a new creation.",
      });
      return;
    }
    this.attempt = undefined;
    this.set({ status: "ready" });
  };
  consumeSuccess = () => {
    if (this.state.status === "success") this.set({ status: "ready" });
  };
}
