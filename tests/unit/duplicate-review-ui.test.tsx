import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DuplicateReviews } from "../../src/features/duplicates/DuplicateReviews";
import { readPendingReviews, reviewDuplicate } from "../../src/features/duplicates/review-api";
import { RoleProvider } from "../../src/providers/RoleProvider";
import type {
  DuplicateReviewDetails,
  ReviewDuplicateResult,
} from "../../src/types/duplicate-review";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  in: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock("../../src/lib/supabase/browser", () => ({
  getSupabaseBrowserClient: () => ({ ...mocks, functions: { invoke: mocks.invoke } }),
}));
const review: DuplicateReviewDetails = {
  review_id: "bbbbbbbb-0000-4000-8000-000000000001",
  review_status: "pending",
  match_score: 0.9,
  match_reasons: ["same_phone", "same_name"],
  flagged_at: "2026-12-01T00:00:00Z",
  reviewed_at: null,
  reviewed_by_name: null,
  beneficiary_id: "aaaaaaaa-0000-4000-8000-000000000002",
  family_name: "Synthetic Cedar",
  phone: null,
  area: "Beirut",
  beneficiary_status: "active",
  registered_at: "2026-12-01T00:00:00Z",
  registered_by_name: "Synthetic Staff",
  matched_beneficiary_id: "aaaaaaaa-0000-4000-8000-000000000001",
  matched_family_name: "Synthetic Cedar Original",
  matched_phone: "+96170123456",
  matched_area: "Beirut",
  matched_status: "active",
  matched_registered_at: "2026-11-01T00:00:00Z",
};
// A second warning for the SAME new household must survive the first decision.
const other = {
  ...review,
  review_id: "bbbbbbbb-0000-4000-8000-000000000002",
  matched_family_name: "Synthetic Elm",
};
const result: ReviewDuplicateResult = {
  review_id: review.review_id,
  status: "confirmed",
  reviewed_at: "2026-12-05T12:00:00Z",
  beneficiary_id: review.beneficiary_id,
  beneficiary_status: "duplicate",
  previous_beneficiary_status: "active",
  matched_beneficiary_id: review.matched_beneficiary_id,
  matched_status: "active",
};
function response(status: number, data: unknown = { success: false, error: "fixture" }) {
  return {
    data,
    error: status === 200 ? null : new Error("fixture"),
    response: new Response(null, { status }),
  };
}
function renderQueue() {
  return render(
    <RoleProvider role="coordinator">
      <DuplicateReviews />
    </RoleProvider>,
  );
}
const firstCard = () =>
  screen.getByRole("region", { name: "Review Synthetic Cedar and Synthetic Cedar Original" });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockReturnValue(mocks);
  mocks.select.mockReturnValue(mocks);
  mocks.eq.mockReturnValue(mocks);
  mocks.order.mockReturnValue(mocks);
  mocks.range.mockResolvedValue({ data: [review, other], error: null });
  mocks.in.mockResolvedValue({
    data: [
      {
        id: review.beneficiary_id,
        family_name: review.family_name,
        area: review.area,
        phone: review.phone,
        status: "duplicate",
      },
      {
        id: review.matched_beneficiary_id,
        family_name: review.matched_family_name,
        area: review.matched_area,
        phone: review.matched_phone,
        status: "active",
      },
    ],
    error: null,
  });
  mocks.invoke.mockResolvedValue(response(200, { success: true, data: result }));
});

describe("review API adapter", () => {
  it("retrieves only pending reviews from the authorized view with stable pagination", async () => {
    mocks.range.mockResolvedValueOnce({
      data: Array.from({ length: 500 }, () => review),
      error: null,
    });
    expect(await readPendingReviews()).toHaveLength(502);
    expect(mocks.from).toHaveBeenCalledWith("duplicate_review_details");
    expect(mocks.eq).toHaveBeenCalledWith("review_status", "pending");
    expect(mocks.range.mock.calls).toEqual([
      [0, 499],
      [500, 999],
    ]);
  });
  it.each([
    null,
    {},
    [null],
    [{ ...review, review_status: "confirmed" }],
    [{ ...review, match_reasons: null }],
    [{ ...review, match_score: 1.5 }],
    [{ ...review, beneficiary_status: "pending" }],
    [{ ...review, matched_beneficiary_id: review.beneficiary_id }],
  ])("rejects malformed or stale pending-queue responses (%#)", async (data) => {
    mocks.range.mockResolvedValueOnce({ data, error: null });
    await expect(readPendingReviews()).rejects.toThrow("Could not load duplicate reviews");
  });
  it.each([401, 403, 409, 500])("handles HTTP %s without retrying the mutation", async (status) => {
    mocks.invoke.mockResolvedValueOnce(response(status));
    expect(
      await reviewDuplicate({ review_id: review.review_id, decision: "confirmed" }),
    ).toMatchObject({ success: false, conflict: status === 409 });
    expect(mocks.invoke).toHaveBeenCalledOnce();
  });
  it.each([
    { ...result, reviewed_at: "not-a-date" },
    { ...result, beneficiary_id: "not-a-uuid" },
    { ...result, matched_beneficiary_id: result.beneficiary_id },
    { ...result, beneficiary_status: "active" },
    { ...result, matched_status: "duplicate" },
  ])("does not confirm an invalid decision receipt (%#)", async (data) => {
    mocks.invoke.mockResolvedValueOnce(response(200, { success: true, data }));
    expect(
      await reviewDuplicate({ review_id: review.review_id, decision: "confirmed" }),
    ).toMatchObject({ success: false });
    expect(mocks.invoke).toHaveBeenCalledOnce();
  });
  it("does not confirm a dismissal that claims a changed household status", async () => {
    mocks.invoke.mockResolvedValueOnce(
      response(200, { success: true, data: { ...result, status: "dismissed" } }),
    );
    expect(
      await reviewDuplicate({ review_id: review.review_id, decision: "dismissed" }),
    ).toMatchObject({ success: false });
  });
  it("rejects malformed or mismatched success receipts", async () => {
    mocks.invoke.mockResolvedValueOnce(
      response(200, { success: true, data: { ...result, review_id: other.review_id } }),
    );
    expect(
      await reviewDuplicate({ review_id: review.review_id, decision: "confirmed" }),
    ).toMatchObject({ success: false });
  });
});

describe("coordinator review UI", () => {
  it("denies volunteers without reading coordinator-only data", () => {
    render(
      <RoleProvider role="volunteer">
        <DuplicateReviews />
      </RoleProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Only coordinators");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("shows loading, matched households, reasons, scores and optional phones", async () => {
    let resolve!: (value: unknown) => void;
    mocks.range.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    renderQueue();
    expect(screen.getByText("Loading...")).toBeVisible();
    await act(async () => {
      resolve({ data: [review], error: null });
    });
    expect(await screen.findByText("Synthetic Cedar Original")).toBeVisible();
    expect(screen.getByText("Similarity: 90%")).toBeVisible();
    expect(screen.getByText("Same phone")).toBeVisible();
    expect(screen.getByText("Same name")).toBeVisible();
    expect(screen.getByText("Not provided")).toBeVisible();
  });
  it.each(["confirmed", "dismissed"] as const)(
    "submits %s once, refreshes statuses and preserves other pending reviews",
    async (decision) => {
      let resolve!: (value: unknown) => void;
      mocks.invoke.mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      );
      renderQueue();
      await screen.findByText("Synthetic Cedar Original");
      const button = within(firstCard()).getByRole("button", {
        name: decision === "confirmed" ? "Confirm duplicate" : "Dismiss review",
      });
      fireEvent.click(button);
      fireEvent.click(button);
      for (const control of screen.getAllByRole("button")) expect(control).toBeDisabled();
      expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith("review-duplicate", {
        method: "POST",
        body: { review_id: review.review_id, decision },
      });
      const status = decision === "confirmed" ? "duplicate" : "active";
      mocks.range.mockResolvedValueOnce({
        data: [{ ...other, beneficiary_status: status }],
        error: null,
      });
      mocks.in.mockResolvedValueOnce({
        data: [
          {
            id: review.beneficiary_id,
            family_name: review.family_name,
            area: review.area,
            phone: review.phone,
            status,
          },
          {
            id: review.matched_beneficiary_id,
            family_name: review.matched_family_name,
            area: review.matched_area,
            phone: review.matched_phone,
            status: "active",
          },
        ],
        error: null,
      });
      await act(async () => {
        resolve(
          response(200, {
            success: true,
            data: { ...result, status: decision, beneficiary_status: status },
          }),
        );
      });
      expect(
        await screen.findByText(
          decision === "confirmed" ? /Duplicate confirmed/ : /Review dismissed/,
        ),
      ).toBeVisible();
      expect(
        screen.queryByRole("region", {
          name: "Review Synthetic Cedar and Synthetic Cedar Original",
        }),
      ).toBeNull();
      expect(
        screen.getByRole("region", { name: "Review Synthetic Cedar and Synthetic Elm" }),
      ).toBeVisible();
      expect(
        screen.getByText(
          `Current household statuses: Synthetic Cedar: ${status}; Synthetic Cedar Original: active`,
        ),
      ).toBeVisible();
      expect(mocks.in).toHaveBeenCalledWith("id", [
        review.beneficiary_id,
        review.matched_beneficiary_id,
      ]);
      expect(mocks.range).toHaveBeenCalledTimes(2);
    },
  );
  it("refreshes authoritative queue after 409, including stale matched statuses", async () => {
    renderQueue();
    await screen.findByText("Synthetic Cedar Original");
    mocks.invoke.mockResolvedValueOnce(response(409));
    mocks.range.mockResolvedValueOnce({
      data: [{ ...review, matched_status: "duplicate" }],
      error: null,
    });
    fireEvent.click(within(firstCard()).getByRole("button", { name: "Confirm duplicate" }));
    expect(await screen.findByText(/This review changed/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm duplicate" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Dismiss review" })).toBeEnabled();
  });
  it.each(["network", "api"])(
    "reconciles %s failures and never retries the decision automatically",
    async (failure) => {
      renderQueue();
      await screen.findByText("Synthetic Cedar Original");
      if (failure === "network") mocks.invoke.mockRejectedValueOnce(new Error("offline"));
      else mocks.invoke.mockResolvedValueOnce(response(500));
      mocks.range.mockResolvedValueOnce({ data: [], error: null });
      fireEvent.click(within(firstCard()).getByRole("button", { name: "Dismiss review" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(/may have been saved/);
      expect(screen.getByText("No pending duplicate reviews")).toBeVisible();
      expect(mocks.invoke).toHaveBeenCalledOnce();
    },
  );
  it("hides stale rows and blocks decisions when queue reconciliation fails, then recovers manually", async () => {
    renderQueue();
    await screen.findByText("Synthetic Cedar Original");
    mocks.range.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(within(firstCard()).getByRole("button", { name: "Confirm duplicate" }));
    expect(await screen.findByText("Could not refresh duplicate reviews")).toBeVisible();
    expect(screen.queryByText(/Duplicate confirmed/)).toBeNull();
    expect(
      await screen.findByText(/queue refresh failed after the decision request/),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Confirm duplicate" })).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh reviews" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh reviews" }));
    expect(await screen.findByText("Synthetic Cedar Original")).toBeVisible();
  });
  it("requires a fresh queue after a household refresh failure", async () => {
    renderQueue();
    await screen.findByText("Synthetic Cedar Original");
    mocks.in.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    fireEvent.click(within(firstCard()).getByRole("button", { name: "Confirm duplicate" }));
    expect(await screen.findByText(/household refresh failed/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Confirm duplicate" })).toBeNull();
  });
});
