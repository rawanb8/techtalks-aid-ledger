import { expect, test } from "@playwright/test";

import { ROUTES } from "../../src/config/routes";

const staffEmail = process.env.PLAYWRIGHT_STAFF_EMAIL;
const staffPassword = process.env.PLAYWRIGHT_STAFF_PASSWORD;

test.beforeEach(async ({ page }) => {
  if (!staffEmail || !staffPassword) {
    test.skip(true, "Set the Playwright staff account credentials.");
    return;
  }

  await page.goto(ROUTES.login);
  await page.getByLabel("Work email").fill(staffEmail);
  await page.getByLabel(/^Password\b/).fill(staffPassword);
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

    const sidebar = page.getByRole("complementary", { name: "AidLedger sidebar" });
    if (width >= 1024) {
      await expect(sidebar).toBeVisible();
      await expect(sidebar.getByRole("link", { name: "Beneficiaries" })).toHaveAttribute(
        "aria-current",
        "location",
      );
      await expect(sidebar.getByRole("link", { name: /Duplicate Reviews/ })).toBeDisabled();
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

  const menu = page.getByRole("dialog", { name: "AidLedger menu" });
  const toggle = page.getByRole("button", { name: "Open navigation" });
  await toggle.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await menu.getByRole("link", { name: "Register household" }).click();
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/\/beneficiaries\/register$/);
});

test("the demo progresses through review and confirmation without losing details on Back", async ({
  page,
}) => {
  await page.goto(ROUTES.registerHousehold);

  await page.getByRole("textbox", { name: "Family name" }).fill("Haddad");
  await page.getByRole("button", { name: "Tripoli" }).click();
  await page.getByRole("checkbox", { name: "Data consent received" }).check();
  await page.getByRole("button", { name: "Preview duplicate check" }).click();
  await expect(page.getByText(/Duplicate checking is unavailable/)).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("Haddad");
  await page.getByRole("button", { name: "Preview duplicate check" }).click();
  await page.getByRole("button", { name: "Continue to confirmation" }).click();
  await expect(page.getByRole("heading", { name: "Confirm & register" })).toBeFocused();
  await expect(page.getByText("Haddad", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Complete demo" }).click();
  await expect(page.getByRole("status", { name: "Validation result" })).toHaveText(
    /No record has been saved/,
  );
  await expect(page.getByRole("textbox", { name: "Family name" })).toHaveValue("");
});
