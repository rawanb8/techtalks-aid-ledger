import { expect, test, type TestInfo } from "@playwright/test";
import { corsHeaders } from "@supabase/supabase-js/cors";

import { ROUTES } from "../../src/config/routes";

const staff = {
  role: "coordinator",
  email: process.env.PLAYWRIGHT_STAFF_EMAIL,
  password: process.env.PLAYWRIGHT_STAFF_PASSWORD,
};

const roleLabel = (info: TestInfo) =>
  info.project.name === "volunteer" ? "Volunteer" : "Coordinator";

const registrationHeaders = {
  ...corsHeaders,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": `${corsHeaders["Access-Control-Allow-Headers"]}, idempotency-key`,
};

test.beforeEach(async ({ page, context }, testInfo) => {
  // Directory reads use synthetic authorized rows, never a hosted beneficiary table.
  await page.route("**/rest/v1/beneficiaries?**", (route) =>
    route.fulfill({
      headers: corsHeaders,
      json: [],
    }),
  );
  if (process.env.AIDLEDGER_REGISTRATION_UI_TEST) {
    const role = roleLabel(testInfo).toLowerCase();
    const response = await page.request.post(`http://127.0.0.1:54329/auth/v1/token?role=${role}`);
    const session = await response.json();
    await context.addCookies([
      {
        name: "sb-127-auth-token",
        value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
        url: "http://localhost:3100",
        sameSite: "Lax",
      },
    ]);
    return;
  }
  if (!staff.email || !staff.password) {
    test.skip(true, `Set the Playwright staff credentials for a synthetic ${staff.role}.`);
    return;
  }

  await page.goto(ROUTES.login);
  await page.getByLabel("Work email").fill(staff.email);
  await page.getByLabel(/^Password\b/).fill(staff.password);
  await page.getByRole("button", { name: "Enter workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`${ROUTES.dashboard}$`));
});

for (const width of [375, 834, 1280, 1672]) {
  test(`registration and guidance fit at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(ROUTES.registerHousehold);

    const heading = page.getByRole("heading", { name: "Register household" });
    const form = page.getByRole("region", { name: "Household details" });
    const guidance = page.getByRole("complementary", { name: "What happens next?" });
    await expect(heading).toBeVisible();
    await expect(form).toBeVisible();
    await expect(guidance).toBeVisible();
    const steps = page.getByRole("navigation", { name: "Registration steps" });
    await expect(steps.locator('[aria-current="step"]')).toHaveText("1Household details");

    const bounds = (await form.boundingBox())!;
    expect(bounds.x).toBeGreaterThan(0);
    const guidanceBounds = (await guidance.boundingBox())!;
    if (width >= 1280) {
      expect(guidanceBounds.x).toBeGreaterThanOrEqual(bounds.x + bounds.width);
      expect(guidanceBounds.y).toBe(bounds.y);
    } else {
      expect(guidanceBounds.y).toBeGreaterThanOrEqual(bounds.y + bounds.height);
    }

    const sidebar = page.locator("aside").filter({
      has: page.locator('nav[aria-label="Main navigation"]'),
    });
    if (width >= 1024) {
      await expect(sidebar).toBeVisible();
      await expect(sidebar.getByText(`NGO ${roleLabel(testInfo)}`, { exact: true })).toBeVisible();
      await expect(sidebar.getByRole("link", { name: "Beneficiaries" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      const duplicateReviews = sidebar.getByRole("link", { name: "Duplicate Reviews" });
      if (roleLabel(testInfo) === "Coordinator") {
        await expect(duplicateReviews).toBeEnabled();
        await expect(duplicateReviews).toHaveAttribute("href", ROUTES.duplicates);
      } else {
        await expect(duplicateReviews).toHaveCount(0);
      }
      const sidebarBounds = (await sidebar.boundingBox())!;
      const sidebarRight = sidebarBounds.x + sidebarBounds.width;
      expect(bounds.x).toBeGreaterThan(sidebarRight);
      const contentRight =
        width >= 1280 ? guidanceBounds.x + guidanceBounds.width : bounds.x + bounds.width;
      expect((bounds.x + contentRight) / 2).toBeCloseTo((width + sidebarRight) / 2, 0);
    } else {
      await expect(sidebar).toBeHidden();
      expect(bounds.x + bounds.width / 2).toBeCloseTo(width / 2, 0);
    }

    const family = (await form.getByRole("textbox", { name: "Family name" }).boundingBox())!;
    const area = (await form.getByRole("textbox", { name: "Area" }).boundingBox())!;
    const phone = (await form
      .getByRole("textbox", { name: "Phone number (optional)" })
      .boundingBox())!;
    expect(family.x).toBe(area.x);
    expect(area.x).toBe(phone.x);
    expect(family.y).toBeLessThan(area.y);
    expect(area.y).toBeLessThan(phone.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("mobile navigation opens and closes without leaving the registration page", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(ROUTES.registerHousehold);

  const menu = page.getByRole("dialog", { name: "Navigation menu" });
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  await toggle.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByText(`NGO ${roleLabel(testInfo)}`, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await menu.getByRole("link", { name: "Register household" }).click();
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/\/beneficiaries\/register$/);
});

test("registration preserves details on Back and displays the mocked saved result", async ({
  page,
}, testInfo) => {
  let saved = false;
  let reads = 0;
  let submissions = 0;
  let receiptReads = 0;
  let requestKey: string;
  const receipt = {
    success: true,
    data: {
      id: "d3cf6deb-a027-4017-a28c-85e63faf9ff4",
      family_name: "Haddad Family",
      status: "active",
      qr_token: "11a0de74-fcfd-43bd-99b7-b8a56cb6f7b6",
      possible_duplicates: [
        { beneficiary_id: "06a270a0-ad12-414e-88cf-883732d1e99c", review_status: "pending" },
      ],
    },
  };
  await page.route("**/rest/v1/beneficiaries?**", (route) => {
    reads++;
    return route.fulfill({
      headers: corsHeaders,
      json: saved
        ? [
            {
              id: "d3cf6deb-a027-4017-a28c-85e63faf9ff4",
              family_name: "Haddad Family",
              area: "Tripoli",
              phone: null,
              status: "active",
            },
          ]
        : [],
    });
  });
  await page.goto(ROUTES.beneficiaries);
  await expect(page.getByText("No beneficiaries yet")).toBeVisible();
  const readsBeforeRegistration = reads;
  await page.route("**/functions/v1/register-beneficiary", async (route) => {
    const headers = registrationHeaders;
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    expect(Boolean(route.request().headers().authorization?.startsWith("Bearer "))).toBe(true);
    const key = route.request().headers()["idempotency-key"];
    expect(key).toMatch(/^[0-9a-f-]{36}$/i);
    if (route.request().method() === "GET") {
      expect(saved).toBe(true);
      expect(key).toBe(requestKey);
      expect(route.request().postData()).toBeNull();
      receiptReads++;
      await route.fulfill({ status: 200, headers, json: receipt });
      return;
    }
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ family_name: "Haddad", area: "Tripoli" });
    submissions++;
    requestKey = key;
    saved = true;
    await route.fulfill({
      status: 201,
      headers,
      json: receipt,
    });
  });
  await page.goto(ROUTES.registerHousehold);

  await page.getByRole("textbox", { name: "Family name" }).fill("Haddad");
  await page.getByRole("button", { name: "Tripoli" }).click();
  await page.getByRole("checkbox", { name: "Data consent received" }).check();
  await page.getByRole("button", { name: "Preview duplicate check" }).click();
  await expect(page.getByText(/Possible duplicates are checked when you register/)).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("Haddad");
  await page.getByRole("button", { name: "Preview duplicate check" }).click();
  await page.getByRole("button", { name: "Continue to confirmation" }).click();
  await expect(page.getByRole("heading", { name: "Confirm & register" })).toBeFocused();
  await expect(page.getByText("Haddad", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Register household", exact: true }).click();
  const result = page.getByRole("status", { name: "Registration result" });
  await expect(result).toContainText("Household registered");
  await expect(result).toContainText("d3cf6deb-a027-4017-a28c-85e63faf9ff4");
  await expect(result).not.toContainText("11a0de74-fcfd-43bd-99b7-b8a56cb6f7b6");
  const qrCard = page.getByRole("img", { name: "Household pickup QR card" });
  await expect(qrCard).toHaveAttribute("src", /^data:image\/png;base64,/);
  const originalQr = (await qrCard.getAttribute("src"))!;
  await expect(result).toContainText("Haddad Family was saved successfully.");
  await expect(result).toContainText("Possible duplicate matches (1). Pending coordinator review.");
  await page.setViewportSize({ width: 375, height: 900 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.screenshot({
    path: `build/registration-${roleLabel(testInfo).toLowerCase()}-receipt-mobile.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("link", { name: "View beneficiaries", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${ROUTES.beneficiaries}$`));
  await expect(page.getByRole("heading", { name: "Beneficiaries", exact: true })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search beneficiaries" })).toHaveValue(
    "d3cf6deb-a027-4017-a28c-85e63faf9ff4",
  );
  await expect(page.getByRole("heading", { name: "Haddad Family", exact: true })).toBeVisible();
  expect(reads).toBeGreaterThan(readsBeforeRegistration);
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Register household", exact: true })
    .click();
  await expect(result).toHaveCount(0);
  await expect(qrCard).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("");
  expect(receiptReads).toBe(0);
  if (process.env.AIDLEDGER_REGISTRATION_UI_TEST) {
    const originalSession = (await page.context().cookies()).find(
      (cookie) => cookie.name === "sb-127-auth-token",
    )!;
    const otherRole = testInfo.project.name === "coordinator" ? "volunteer" : "coordinator";
    const response = await page.request.post(
      `http://127.0.0.1:54329/auth/v1/token?role=${otherRole}`,
    );
    const otherSession = await response.json();
    await page
      .context()
      .addCookies([
        {
          ...originalSession,
          value: `base64-${Buffer.from(JSON.stringify(otherSession)).toString("base64url")}`,
        },
      ]);
    await page.goto(ROUTES.registerHousehold);
    await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("");
    await expect(result).toHaveCount(0);
    await expect(qrCard).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View last registration receipt" })).toHaveCount(
      0,
    );
    expect(receiptReads).toBe(0);
    await page.context().addCookies([originalSession]);
    await page.goto(ROUTES.registerHousehold);
  }
  await page.getByRole("button", { name: "View last registration receipt" }).click();
  await expect(result).toBeVisible();
  await expect(result).toContainText(receipt.data.id);
  await expect(result).not.toContainText(receipt.data.qr_token);
  await expect(qrCard).toHaveAttribute("src", originalQr);
  expect(receiptReads).toBe(1);
  expect(submissions).toBe(1);
  await page.getByRole("button", { name: "Register another household" }).click();
  await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("");
});

for (const failure of [400, 500, "network"] as const) {
  test(`registration preserves details after mocked ${failure} failure`, async ({ page }) => {
    let submissions = 0;
    let statusReads = 0;
    let requestKey: string;
    const recoveredHousehold = {
      id: "aaaaaaaa-0000-4000-8000-000000000004",
      family_name: "Synthetic Test Household",
      area: "Tripoli",
      phone: null,
      status: "active",
    };
    // Model a saved household whose acknowledgement was lost. Finding the same
    // name remains evidence to investigate, not proof of this submission's success.
    await page.route("**/rest/v1/beneficiaries?**", (route) =>
      route.fulfill({
        headers: corsHeaders,
        json: failure !== 400 && submissions > 0 ? [recoveredHousehold] : [],
      }),
    );
    await page.route("**/functions/v1/register-beneficiary", async (route) => {
      const headers = registrationHeaders;
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      expect(route.request().headers().authorization).toMatch(/^Bearer /);
      const key = route.request().headers()["idempotency-key"];
      expect(key).toMatch(/^[0-9a-f-]{36}$/i);
      if (route.request().method() === "GET") {
        expect(failure).not.toBe(400);
        expect(key).toBe(requestKey);
        expect(route.request().postData()).toBeNull();
        statusReads++;
        if (statusReads === 1) {
          await route.fulfill({
            status: 404,
            headers,
            json: { success: false, error: "No committed receipt found" },
          });
        } else {
          await route.fulfill({
            status: 200,
            headers,
            json: {
              success: true,
              data: {
                id: recoveredHousehold.id,
                family_name: recoveredHousehold.family_name,
                status: recoveredHousehold.status,
                qr_token: "bbbbbbbb-0000-4000-8000-000000000001",
                possible_duplicates: [],
              },
            },
          });
        }
        return;
      }
      expect(route.request().method()).toBe("POST");
      expect(route.request().postDataJSON()).toEqual({
        family_name: recoveredHousehold.family_name,
        area: recoveredHousehold.area,
      });
      requestKey = key;
      submissions++;
      if (failure === "network") await route.abort("connectionfailed");
      else
        await route.fulfill({
          status: failure,
          headers,
          json: { success: false, error: "Synthetic failure" },
        });
    });
    await page.goto(ROUTES.registerHousehold);
    await page.getByRole("textbox", { name: "Family name" }).fill("Synthetic Test Household");
    await page.getByRole("button", { name: "Tripoli" }).click();
    await page.getByRole("checkbox", { name: "Data consent received" }).check();
    await page.getByRole("button", { name: "Preview duplicate check" }).click();
    await page.getByRole("button", { name: "Continue to confirmation" }).click();
    const submit = page.getByRole("button", { name: "Register household", exact: true });
    await submit.click();
    const notice = page
      .getByRole("region", { name: "Confirm & register", exact: true })
      .getByRole("status");
    const message =
      failure === 400
        ? "The request was rejected. Check the original registration status before changing its details."
        : failure === 500
          ? "The server could not confirm registration. Use Check registration status before submitting again."
          : "Connection interrupted. Registration may have been saved. Use Check registration status when connected.";
    await expect(notice).toContainText(message);
    await expect(page.getByRole("status", { name: "Registration result" })).toHaveCount(0);
    await expect(page.getByText("Synthetic Test Household", { exact: true })).toBeVisible();
    if (failure === 400) {
      await expect(notice).toContainText("Registration needs attention");
      await expect(submit).toBeEnabled();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue(
        "Synthetic Test Household",
      );
      await expect(page.getByRole("textbox", { name: "Area" })).toHaveValue("Tripoli");
      expect(statusReads).toBe(0);
    } else {
      await expect(notice).toContainText("Registration outcome unresolved");
      await expect(submit).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Retry original registration" })).toBeEnabled();
      await page.getByRole("button", { name: "Check registration status" }).click();
      await expect(notice).toContainText("No committed receipt is visible yet");
      expect(statusReads).toBe(1);
      await page.getByRole("link", { name: "Check beneficiaries", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${ROUTES.beneficiaries}$`));
      await expect(page.getByRole("searchbox", { name: "Search beneficiaries" })).toHaveValue(
        "Synthetic Test Household",
      );
      await expect(page.getByText(/A similar family name alone does not prove/)).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Synthetic Test Household", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Register household", exact: true })
        .click();
      await expect(
        page.getByText("Registration outcome unresolved", { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("status", { name: "Registration result" })).toHaveCount(0);
      await page
        .getByRole("textbox", { name: "Family name" })
        .fill("Different Synthetic Household");
      await page.getByRole("button", { name: "Tripoli" }).click();
      await page.getByRole("checkbox", { name: "Data consent received" }).check();
      await page.getByRole("button", { name: "Preview duplicate check" }).click();
      await page.getByRole("button", { name: "Continue to confirmation" }).click();
      await page.getByRole("button", { name: "Retry original registration" }).click();
      await expect(notice).toContainText("These details differ from the interrupted registration");
      expect(submissions).toBe(1);
      await page.getByRole("button", { name: "Check registration status" }).click();
      const result = page.getByRole("status", { name: "Registration result" });
      await expect(result).toContainText(recoveredHousehold.id);
      await expect(result).toContainText("Household registered");
      await expect(page.getByRole("img", { name: "Household pickup QR card" })).toHaveAttribute(
        "src",
        /^data:image\/png;base64,/,
      );
      expect(statusReads).toBe(2);
    }
    expect(submissions).toBe(1);
  });
}

test("invalid registration details never submit a request", async ({ page }) => {
  let submissions = 0;
  await page.route("**/functions/v1/register-beneficiary", async (route) => {
    submissions++;
    await route.abort();
  });
  await page.goto(ROUTES.registerHousehold);
  const preview = page.getByRole("button", { name: "Preview duplicate check" });
  await preview.click();
  await expect(page.getByRole("textbox", { name: "Family name" })).toBeFocused();
  await page.getByRole("textbox", { name: "Family name" }).fill("Synthetic Test Household");
  await preview.click();
  await expect(page.getByRole("textbox", { name: "Area" })).toBeFocused();
  expect(submissions).toBe(0);
});

test("guests cannot open beneficiary or registration pages", async ({ page, context }) => {
  await context.clearCookies();
  for (const route of [ROUTES.beneficiaries, ROUTES.registerHousehold]) {
    await page.goto(route);
    await expect(page).toHaveURL(new RegExp(`${ROUTES.login}$`));
    await expect(page.getByRole("textbox", { name: "Family name" })).toHaveCount(0);
  }
});
