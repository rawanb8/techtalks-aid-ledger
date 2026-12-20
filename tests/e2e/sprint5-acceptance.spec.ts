import { expect, test, type Page } from "@playwright/test";
import { corsHeaders } from "@supabase/supabase-js/cors";

async function signIn(page: Page, role: string) {
  const response = await page.request.post("http://127.0.0.1:54329/auth/v1/token?role=" + role);
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: "base64-" + Buffer.from(JSON.stringify(await response.json())).toString("base64url"),
      url: "http://localhost:3100",
      sameSite: "Lax",
    },
  ]);
}
async function confirmForm(page: Page) {
  await page.getByRole("textbox", { name: "Family name" }).fill("Synthetic Cedar");
  await page.getByRole("textbox", { name: "Area", exact: true }).fill("Test area");
  await page.getByRole("checkbox", { name: "Data consent received" }).check();
  await page.getByRole("button", { name: "Preview duplicate check" }).click();
  await page.getByRole("button", { name: "Continue to confirmation" }).click();
  await page.getByRole("button", { name: "Register household", exact: true }).click();
}
test.beforeEach(async ({ page }, info) => signIn(page, info.project.name));

test("topbar household search opens the authorized directory", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Search households", exact: true }).click();
  await expect(page).toHaveURL(/\/beneficiaries$/);
  await expect(page.getByRole("searchbox", { name: "Search beneficiaries" })).toBeVisible();
});

test("reload, missing receipt and confirmed cancellation preserve the original key", async ({
  page,
}) => {
  let key = "";
  let posts = 0;
  await page.route("**/functions/v1/register-beneficiary", async (route) => {
    if (route.request().method() === "OPTIONS")
      return route.fulfill({
        status: 204,
        headers: {
          ...corsHeaders,
          "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
          "Access-Control-Allow-Headers":
            "authorization,apikey,content-type,x-client-info,idempotency-key",
        },
      });
    const current = route.request().headers()["idempotency-key"];
    if (key) expect(current).toBe(key);
    else key = current;
    if (route.request().method() === "POST") {
      posts++;
      return route.abort();
    }
    if (route.request().method() === "GET")
      return route.fulfill({
        status: 404,
        headers: corsHeaders,
        json: { success: false, error: "No committed receipt found; outcome unknown" },
      });
    return route.fulfill({
      headers: corsHeaders,
      json: { success: true, data: { status: "cancelled", request_key: key } },
    });
  });
  await page.goto("/beneficiaries/register");
  await expect(page.getByText("Registration outcome unresolved", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Data consent received" })).not.toBeChecked();
  await confirmForm(page);
  await expect(page.getByText("Registration outcome unresolved", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Check registration status", exact: true }).click();
  await expect(page.getByText(/No committed receipt is visible/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel interrupted registration", exact: true }).click();
  await expect(
    page.getByRole("group", { name: "Confirm interrupted registration cancellation" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
  await page.getByRole("button", { name: "Start a new registration" }).click();
  await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("");
  expect(posts).toBe(1);
  await page.reload();
  await expect(page.getByText("Registration outcome unresolved", { exact: true })).toHaveCount(0);
});

test("cancellation recovers an existing receipt and its original QR", async ({ page }) => {
  const receipt = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    family_name: "Synthetic Cedar",
    status: "active",
    qr_token: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    possible_duplicates: [],
  };
  await page.route("**/functions/v1/register-beneficiary", (route) => {
    if (route.request().method() === "OPTIONS")
      return route.fulfill({
        status: 204,
        headers: {
          ...corsHeaders,
          "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
          "Access-Control-Allow-Headers":
            "authorization,apikey,content-type,x-client-info,idempotency-key",
        },
      });
    if (route.request().method() === "POST") return route.abort();
    return route.fulfill({ headers: corsHeaders, json: { success: true, data: receipt } });
  });
  await page.goto("/beneficiaries/register");
  await confirmForm(page);
  await page.getByRole("button", { name: "Cancel interrupted registration", exact: true }).click();
  await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
  await expect(page.getByRole("img", { name: "Household pickup QR card" })).toBeVisible();
  await page.goto("/beneficiaries");
  await page
    .getByRole("link", { name: "Recover my registration receipt", exact: true })
    .first()
    .click();
  await expect(page.getByText("Registration outcome unresolved", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "View last registration receipt" }).click();
  await expect(page.getByRole("img", { name: "Household pickup QR card" })).toBeVisible();
});

test("closed-round reconciliation is reachable, read-only and coordinator-only", async ({
  page,
}, info) => {
  const seeded = await page.request.post("http://127.0.0.1:54329/__test__/assignment-round", {
    data: { workflow: true, status: "completed" },
  });
  const round = await seeded.json();
  if (info.project.name === "volunteer") {
    await page.goto(`/distributions/${round.id}/pickup-status`);
    await expect(page).toHaveURL(/\/dashboard$/);
    return;
  }
  let writes = 0;
  let reads = 0;
  await page.route("**/functions/v1/verify-pickup", (route) => {
    writes++;
    return route.abort();
  });
  await page.route("**/functions/v1/pickup-status", (route) => {
    reads++;
    expect(route.request().postDataJSON()).toEqual({
      round_id: round.id,
      qr_token: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    });
    return route.fulfill({
      headers: corsHeaders,
      json: {
        success: true,
        data:
          reads === 1
            ? { status: "completed", picked_up_at: "2026-12-20T10:00:00Z" }
            : { status: "pending" },
      },
    });
  });
  await page.goto(`/distributions/${round.id}`);
  await page.getByRole("link", { name: "Check pickup status", exact: true }).click();
  await page.getByLabel("AidLedger QR code").fill("invalid");
  await page.getByRole("button", { name: "Check pickup status", exact: true }).click();
  await expect(page.getByText(/Enter the complete AidLedger QR code/)).toBeVisible();
  expect(reads).toBe(0);
  await page
    .getByLabel("AidLedger QR code")
    .fill("aidledger:v1:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  await page.getByRole("button", { name: "Check pickup status", exact: true }).click();
  await expect(page.getByText("Pickup already recorded", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Check status again" }).click();
  await expect(page.getByText("No pickup visible at lookup time", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Confirm pickup/ })).toHaveCount(0);
  expect(writes).toBe(0);
});

for (const width of [360, 1440])
  test(`website routes and overflow at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const seeded = await page.request.post("http://127.0.0.1:54329/__test__/assignment-round", {
      data: { workflow: true, status: "planned" },
    });
    const round = await seeded.json();
    const pages = [
      "/dashboard",
      "/beneficiaries",
      "/beneficiaries/register",
      "/verify",
      "/distributions",
      "/distributions/new",
      `/distributions/${round.id}`,
      `/distributions/${round.id}/assign`,
      "/duplicates",
      "/reports",
    ];
    for (const path of pages) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBeLessThan(400);
      await expect(page.getByRole("main")).toBeVisible();
      await expect(page.locator("main h1").first()).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        path,
      ).toBe(true);
      await expect(page.getByText("Application error", { exact: false })).toHaveCount(0);
    }
    await page.goto("/beneficiaries");
    if (width === 360) {
      await page.getByRole("button", { name: "Toggle navigation" }).click();
      const menu = page.getByRole("dialog", { name: "Navigation menu" });
      await expect(menu).toBeVisible();
      await page.keyboard.press("Shift+Tab");
      expect(await menu.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    }
    await expect(page.getByRole("heading", { name: "Beneficiaries", exact: true })).toBeVisible();
    await expect(page.getByText("No beneficiaries yet", { exact: true })).toBeVisible();
    await page.screenshot({
      path: `build/sprint5-${info.project.name}-${width}.png`,
      fullPage: true,
    });
    await page.context().clearCookies();
    await page.goto("/reports");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: "Enter workspace" })).toBeVisible();
  });
