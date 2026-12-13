import { describe, expect, it, vi } from "vitest";
import { createLifecycleHandler } from "../../supabase/functions/change-beneficiary-status/handler";

const beneficiary = "a2121000-0000-4000-8000-000000000001";
const actor = "a2120000-0000-4000-8000-000000000001";
const input = { beneficiary_id: beneficiary, status: "inactive" };
const time = "2026-12-13T10:00:00Z";

function setup(role = "coordinator") {
  const change = vi.fn(async (): Promise<{ data: unknown; error: unknown }> => ({
    data: { ...input, changed_at: time },
    error: null,
  }));
  const handler = createLifecycleHandler({
    allowedOrigins: ["https://app.example.test"],
    verifyUser: async (token) => ({
      data: { user: token === "staff" ? { id: actor } : null },
      error: null,
    }),
    findStaff: async () => ({ data: { role }, error: null }),
    change,
  });
  const send = (body: unknown = input, token = "staff", origin = "https://app.example.test") =>
    handler(
      new Request("https://api.example.test", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: JSON.stringify(body),
      }),
    );
  return { send, change };
}

describe("household lifecycle handler", () => {
  it("accepts a valid coordinator request and derives the actor from the session", async () => {
    const { send, change } = setup();
    const result = await send();
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual({ success: true, data: { ...input, changed_at: time } });
    expect(change).toHaveBeenCalledExactlyOnceWith({
      p_beneficiary_id: beneficiary,
      p_status: "inactive",
      p_actor: actor,
    });
  });

  it("denies volunteers, invalid credentials, unapproved origins and spoofed actor fields", async () => {
    const { send, change } = setup();
    const volunteer = setup("volunteer");
    expect((await volunteer.send()).status).toBe(403);
    expect((await send(input, "invalid")).status).toBe(401);
    expect((await send(input, "staff", "https://other.example.test")).status).toBe(403);
    expect((await send({ ...input, actor })).status).toBe(400);
    expect((await send({ ...input, status: "duplicate" })).status).toBe(400);
    expect(change).not.toHaveBeenCalled();
    expect(volunteer.change).not.toHaveBeenCalled();
  });

  it("rejects stale changes and never forwards SQL diagnostics or invalid receipts", async () => {
    const { send, change } = setup();
    change.mockResolvedValueOnce({ data: null, error: { code: "AL409", details: "private" } });
    const conflict = await send();
    expect(conflict.status).toBe(409);
    expect(await conflict.text()).not.toContain("private");
    change.mockResolvedValueOnce({
      data: { ...input, beneficiary_id: actor, changed_at: time },
      error: null,
    });
    expect((await send()).status).toBe(503);
  });
});
