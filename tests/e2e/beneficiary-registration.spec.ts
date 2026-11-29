import { expect, test } from "@playwright/test";
import { corsHeaders } from "@supabase/supabase-js/cors";

import { ROUTES } from "../../src/config/routes";

const staff = {
  role: "coordinator",
  email: process.env.PLAYWRIGHT_STAFF_EMAIL,
  password: process.env.PLAYWRIGHT_STAFF_PASSWORD,
};

test.beforeEach(async ({ page }) => {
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
  test(`registration and guidance fit at ${width}px`, async ({ page }) => {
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
      await expect(sidebar.getByText("NGO Coordinator", { exact: true })).toBeVisible();
      await expect(sidebar.getByRole("link", { name: "Beneficiaries" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      const duplicateReviews = sidebar.getByRole("link", { name: "Duplicate Reviews" });
      await expect(duplicateReviews).toBeEnabled();
      await expect(duplicateReviews).toHaveAttribute("href", ROUTES.duplicates);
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
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(ROUTES.registerHousehold);

  const menu = page.getByRole("dialog", { name: "Navigation menu" });
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  await toggle.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByText("NGO Coordinator", { exact: true })).toBeVisible();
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
}) => {
  await page.route("**/functions/v1/register-beneficiary", async (route) => {
    const headers = { ...corsHeaders, "Access-Control-Allow-Methods": "POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    expect(route.request().method()).toBe("POST");
    expect(Boolean(route.request().headers().authorization?.startsWith("Bearer "))).toBe(true);
    expect(route.request().postDataJSON()).toEqual({ family_name: "Haddad", area: "Tripoli" });
    await route.fulfill({
      status: 201,
      headers,
      json: {
        success: true,
        data: {
          id: "d3cf6deb-a027-4017-a28c-85e63faf9ff4",
          family_name: "Haddad",
          status: "active",
          qr_token: "11a0de74-fcfd-43bd-99b7-b8a56cb6f7b6",
          possible_duplicates: [],
        },
      },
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
  await expect(result).toContainText("11a0de74-fcfd-43bd-99b7-b8a56cb6f7b6");
  await page.getByRole("button", { name: "Register another household" }).click();
  await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("");
});
