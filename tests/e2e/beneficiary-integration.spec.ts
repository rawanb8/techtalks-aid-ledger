import { expect, test, type Page } from "@playwright/test";
import { corsHeaders } from "@supabase/supabase-js/cors";
import type { DuplicateReviewDetails } from "../../src/types/duplicate-review";

test.skip(
  !process.env.AIDLEDGER_REGISTRATION_UI_TEST,
  "Run with playwright.registration.config.ts and the loopback fixture.",
);

// Browser SDK and real Next route guards, with synthetic HTTP fixtures.
// These tests do not establish database persistence, transactions or RLS.
const household = {
  id: "aaaaaaaa-0000-4000-8000-000000000002",
  family_name: "Synthetic Cedar",
  area: "Beirut",
  phone: null,
  status: "active",
};
const original = {
  ...household,
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  family_name: "Synthetic Cedar Original",
  phone: "+96170123456",
};
const review: DuplicateReviewDetails = {
  review_id: "bbbbbbbb-0000-4000-8000-000000000001",
  review_status: "pending",
  match_score: 0.9,
  match_reasons: ["same_phone", "same_name"],
  flagged_at: "2026-12-01T00:00:00Z",
  reviewed_at: null,
  reviewed_by_name: null,
  beneficiary_id: household.id,
  family_name: household.family_name,
  phone: household.phone,
  area: household.area,
  beneficiary_status: "active",
  registered_at: "2026-12-01T00:00:00Z",
  registered_by_name: "Synthetic Staff",
  matched_beneficiary_id: original.id,
  matched_family_name: original.family_name,
  matched_phone: original.phone,
  matched_area: original.area,
  matched_status: "active",
  matched_registered_at: "2026-11-01T00:00:00Z",
};
async function signIn(page: Page, role: string) {
  const response = await page.request.post(`http://127.0.0.1:54329/auth/v1/token?role=${role}`);
  const session = await response.json();
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
      url: "http://localhost:3100",
      sameSite: "Lax",
    },
  ]);
}

test.beforeEach(async ({ page }, info) => {
  await signIn(page, info.project.name);
});

test("both staff roles can search authorized records and recover directory states", async ({
  page,
}, info) => {
  let state = "loading";
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/rest/v1/beneficiaries?**", async (route) => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    const fields = new URL(route.request().url()).searchParams.get("select")?.split(",");
    expect(fields).toEqual(
      info.project.name === "coordinator"
        ? ["id", "family_name", "area", "phone", "status"]
        : ["id", "family_name", "area", "status"],
    );
    if (state === "loading") await gate;
    if (state === "error")
      return route.fulfill({
        status: 500,
        headers: corsHeaders,
        json: { message: "Synthetic failure" },
      });
    return route.fulfill({
      headers: corsHeaders,
      json:
        state === "empty"
          ? []
          : [
              household,
              { ...original, status: "inactive" },
              {
                ...original,
                id: "aaaaaaaa-0000-4000-8000-000000000003",
                family_name: "Synthetic Elm",
                status: "duplicate",
              },
            ],
    });
  });
  await page.goto("/beneficiaries");
  await expect(page.getByText("Loading...")).toBeVisible();
  state = "ready";
  release();
  await expect(
    page.getByRole("heading", { name: household.family_name, exact: true }),
  ).toBeVisible();
  for (const status of ["active", "inactive", "duplicate"])
    await expect(page.getByText(status, { exact: true })).toBeVisible();
  if (info.project.name === "coordinator") {
    await expect(page.getByText("Not provided")).toBeVisible();
    await expect(page.getByText(original.phone)).toHaveCount(2);
    await expect(page.getByRole("button", { name: "View QR card" })).toHaveCount(3);
  } else {
    await expect(page.getByText("Phone", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Not provided")).toHaveCount(0);
    await expect(page.getByText(original.phone)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View QR card" })).toHaveCount(0);
  }
  const search = page.getByRole("searchbox", { name: "Search beneficiaries" });
  const statusFilter = page.getByRole("combobox", { name: "Household status" });
  await statusFilter.selectOption("inactive");
  await expect(page.getByRole("heading", { name: original.family_name })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Synthetic Elm" })).toHaveCount(0);
  await search.fill("ELM");
  await expect(page.getByText("No matching beneficiaries")).toBeVisible();
  await statusFilter.selectOption("all");
  await expect(page.getByRole("heading", { name: "Synthetic Elm" })).toBeVisible();
  await expect(page.getByRole("heading", { name: household.family_name, exact: true })).toHaveCount(
    0,
  );
  await search.fill(household.id);
  await expect(
    page.getByRole("heading", { name: household.family_name, exact: true }),
  ).toBeVisible();
  await search.fill("No match");
  await expect(page.getByText("No matching beneficiaries")).toBeVisible();
  await expect(page).toHaveURL(/\/beneficiaries$/);
  await page.setViewportSize({ width: 375, height: 900 });
  await search.fill("");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.screenshot({ path: "build/directory-" + info.project.name + "-mobile.png", fullPage: true });
  state = "empty";
  await page.getByRole("button", { name: "Refresh beneficiaries" }).click();
  await expect(page.getByText("No beneficiaries yet")).toBeVisible();
  state = "error";
  await page.getByRole("button", { name: "Refresh beneficiaries" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Could not load beneficiaries",
  );
  state = "ready";
  await page.getByRole("button", { name: "Refresh beneficiaries" }).click();
  await expect(
    page.getByRole("heading", { name: household.family_name, exact: true }),
  ).toBeVisible();
});

test("review page denies volunteers and guests without requesting review data", async ({
  page,
  context,
}, info) => {
  let reads = 0;
  await page.route("**/rest/v1/duplicate_review_details?**", (route) => {
    reads++;
    return route.fulfill({ headers: corsHeaders, json: [review] });
  });
  if (info.project.name === "volunteer") {
    await page.goto("/duplicates");
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(reads).toBe(0);
  }
  await context.clearCookies();
  await page.goto("/duplicates");
  await expect(page).toHaveURL(/\/login$/);
  expect(reads).toBe(0);
});

for (const decision of ["confirmed", "dismissed", "conflict", "network"] as const) {
  test(`coordinator review handles ${decision} with authoritative refresh`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "coordinator", "Coordinator-only decisions");
    let decided = false;
    let submissions = 0;
    let reads = 0;
    let householdReads = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/rest/v1/duplicate_review_details?**", (route) => {
      reads++;
      return route.fulfill({
        headers: corsHeaders,
        json: decided
          ? [
              {
                ...review,
                review_id: "bbbbbbbb-0000-4000-8000-000000000002",
                matched_family_name: "Synthetic Elm",
                beneficiary_status: decision === "confirmed" ? "duplicate" : "active",
              },
            ]
          : [review],
      });
    });
    await page.route("**/rest/v1/beneficiaries?**", (route) => {
      householdReads++;
      return route.fulfill({
        headers: corsHeaders,
        json: [
          { ...household, status: decision === "confirmed" ? "duplicate" : "active" },
          original,
        ],
      });
    });
    await page.route("**/functions/v1/review-duplicate", async (route) => {
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: corsHeaders });
      expect(route.request().headers().authorization).toMatch(/^Bearer /);
      expect(route.request().postDataJSON()).toEqual({
        review_id: review.review_id,
        decision: decision === "confirmed" ? "confirmed" : "dismissed",
      });
      submissions++;
      await gate;
      decided = true;
      if (decision === "network") return route.abort("connectionfailed");
      if (decision === "conflict")
        return route.fulfill({
          status: 409,
          headers: corsHeaders,
          json: { success: false, error: "Already resolved" },
        });
      return route.fulfill({
        headers: corsHeaders,
        json: {
          success: true,
          data: {
            review_id: review.review_id,
            status: decision,
            reviewed_at: "2026-12-05T12:00:00Z",
            beneficiary_id: household.id,
            beneficiary_status: decision === "confirmed" ? "duplicate" : "active",
            previous_beneficiary_status: "active",
            matched_beneficiary_id: original.id,
            matched_status: "active",
          },
        },
      });
    });
    await page.goto("/duplicates");
    await expect(page.getByText("Similarity: 90%")).toBeVisible();
    const readsBeforeDecision = reads;
    await expect(page.getByText("Same phone")).toBeVisible();
    await page.setViewportSize({ width: 375, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page
      .getByRole("button", {
        name: decision === "confirmed" ? "Confirm duplicate" : "Dismiss review",
      })
      .click();
    await expect(page.getByRole("button", { name: "Confirm duplicate" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Dismiss review" })).toBeDisabled();
    await expect.poll(() => submissions).toBe(1);
    release();
    await expect(
      page.getByRole("region", { name: "Review Synthetic Cedar and Synthetic Elm" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Review Synthetic Cedar and Synthetic Cedar Original" }),
    ).toHaveCount(0);
    if (decision === "conflict") await expect(page.getByText(/This review changed/)).toBeVisible();
    else if (decision === "network")
      await expect(page.getByRole("main").getByRole("alert")).toContainText("may have been saved");
    else
      await expect(
        page.getByText(decision === "confirmed" ? /Duplicate confirmed/ : /Review dismissed/),
      ).toBeVisible();
    expect(submissions).toBe(1);
    expect(reads).toBeGreaterThan(readsBeforeDecision);
    expect(householdReads).toBe(1);
    await page.screenshot({ path: `build/review-${decision}-mobile.png`, fullPage: true });
    await page.reload();
    await expect(page.getByRole("region", { name: "Review Synthetic Cedar and Synthetic Elm" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Review Synthetic Cedar and Synthetic Cedar Original" })).toHaveCount(0);
    // Entering the directory must read again, reflecting the authoritative status.
    await page.goto("/beneficiaries");
    await expect(
      page.getByText(decision === "confirmed" ? "duplicate" : "active", { exact: true }).first(),
    ).toBeVisible();
    expect(householdReads).toBeGreaterThan(1);
  });
}
