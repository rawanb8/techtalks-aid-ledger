import { webcrypto } from "node:crypto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useRegistrationRecovery } from "../../../src/features/beneficiaries/use-registration-recovery";
import {
  cancelRegistration,
  recoverRegistration,
  registerBeneficiary,
} from "../../../src/features/beneficiaries/registration-api";

vi.mock("../../../src/features/beneficiaries/registration-api", () => ({
  registerBeneficiary: vi.fn(),
  recoverRegistration: vi.fn(),
  cancelRegistration: vi.fn(),
}));
const actor = "11111111-1111-4111-8111-111111111111";
const marker = `aidledger:registration:pending:${actor}`;
const payload = { family_name: "Synthetic Cedar", area: "Test area" };
const data = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  family_name: payload.family_name,
  status: "active" as const,
  qr_token: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  possible_duplicates: [],
};
const unknown = {
  success: false as const,
  outcome: "unknown" as const,
  error: "Connection interrupted",
};
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.stubGlobal("crypto", webcrypto);
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: async (_key: string, run: () => unknown) => run() },
  });
});
async function open(id = actor) {
  const hook = renderHook(() => useRegistrationRecovery(id));
  await waitFor(() => expect(hook.result.current.state.status).not.toBe("checking"));
  return hook;
}
it("creates no request on mount and clears a verified success immediately", async () => {
  const hook = await open();
  expect(hook.result.current.state.status).toBe("ready");
  expect(localStorage.getItem(marker)).toBeNull();
  vi.mocked(registerBeneficiary).mockResolvedValue({ success: true, data });
  await act(async () => hook.result.current.submit(payload));
  expect(hook.result.current.state.status).toBe("saved");
  expect(localStorage.getItem(marker)).toBeNull();
  hook.unmount();
  const next = await open();
  expect(next.result.current.state.status).toBe("ready");
  expect(next.result.current.receiptAvailable).toBe(true);
});
it("retains a key across reload and missing receipt, and cancels without original details", async () => {
  vi.mocked(registerBeneficiary).mockResolvedValue(unknown);
  const first = await open();
  await act(async () => first.result.current.submit(payload));
  const stored = localStorage.getItem(marker)!;
  expect(stored).not.toContain(payload.family_name);
  expect(stored).not.toContain(payload.area);
  const key = JSON.parse(stored).key;
  first.unmount();
  const next = await open();
  vi.mocked(recoverRegistration).mockResolvedValue({
    ...unknown,
    error: "No committed receipt found",
  });
  await act(async () => next.result.current.check());
  expect(localStorage.getItem(marker)).toBe(stored);
  vi.mocked(cancelRegistration).mockResolvedValue({
    success: false,
    outcome: "cancelled",
    error: "Cancelled",
  });
  await act(async () => next.result.current.cancel());
  expect(cancelRegistration).toHaveBeenCalledWith({ actorId: actor, requestKey: key });
  expect(localStorage.getItem(marker)).toBeNull();
  expect(next.result.current.state.status).toBe("cancelled");
});
it("recovers the original receipt when cancellation loses to registration", async () => {
  vi.mocked(registerBeneficiary).mockResolvedValue(unknown);
  const hook = await open();
  await act(async () => hook.result.current.submit(payload));
  vi.mocked(cancelRegistration).mockResolvedValue({ success: true, data });
  await act(async () => hook.result.current.cancel());
  expect(hook.result.current.state).toMatchObject({ status: "saved", data });
  expect(localStorage.getItem(marker)).toBeNull();
});
it("preserves uncertain cancellation and isolates another actor", async () => {
  vi.mocked(registerBeneficiary).mockResolvedValue(unknown);
  const hook = await open();
  await act(async () => hook.result.current.submit(payload));
  const stored = localStorage.getItem(marker);
  vi.mocked(cancelRegistration).mockResolvedValue(unknown);
  await act(async () => hook.result.current.cancel());
  expect(hook.result.current.state.status).toBe("unresolved");
  expect(localStorage.getItem(marker)).toBe(stored);
  hook.unmount();
  const other = await open("22222222-2222-4222-8222-222222222222");
  expect(other.result.current.state.status).toBe("ready");
  expect(localStorage.getItem(marker)).toBe(stored);
});
