import { expect, test, type Page } from "@playwright/test";

test.skip(
  !process.env.AIDLEDGER_DISTRIBUTION_UI_TEST,
  "Run with playwright.distributions.config.ts and the local auth fixture.",
);

async function openModule(page: Page, name: string) {
  if (await page.getByRole("button", { name: "Toggle navigation" }).isVisible()) {
    const viewport = page.viewportSize();
    if (viewport && viewport.width < 1024)
      await page.getByRole("button", { name: "Toggle navigation" }).click();
  }
  const navs = page.getByRole("navigation", { name: "Main navigation" });
  const nav = (await page.getByRole("dialog", { name: "Navigation menu" }).isVisible())
    ? page.getByRole("dialog").getByRole("navigation", { name: "Main navigation" })
    : navs;
  await nav.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(name === "Distributions" ? "/distributions$" : "/dashboard$"),
  );
}
async function roundDetails(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Round name", exact: true }).fill(name);
  await page.getByLabel(/^Distribution date/).fill("2026-12-10");
  await page.getByRole("button", { name: "Continue to households" }).click();
  await expect(page.getByRole("searchbox", { name: "Search households" })).toBeVisible();
}
async function count(page: Page, label: string, expected: number) {
  await expect(
    page
      .locator("dl:visible > div")
      .filter({ has: page.locator("dt", { hasText: label }) })
      .locator("dd"),
  ).toHaveText(String(expected));
}
async function fits(page: Page) {
  // The app shell animates sidebar padding when the viewport crosses 1024px.
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

test.beforeEach(async ({ page, context }) => {
  // Seed a test session. The real proxy and every server page still verify it
  // against the loopback upstream. Sign-in itself has separate auth coverage.
  const response = await page.request.post("http://127.0.0.1:54329/auth/v1/token");
  const session = await response.json();
  await context.addCookies([
    {
      name: "sb-127-auth-token",
      value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
      url: "http://localhost:3100",
      sameSite: "Lax",
    },
  ]);
  await page.goto("/distributions");
  await expect(
    page.getByRole("heading", { name: "Distributions", exact: true, level: 1 }),
  ).toBeVisible();
});

for (const width of [375, 834, 1440]) {
  test(`continuous planning, selection and responsive layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await fits(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `build/distributions-${width}-list.png`,
      fullPage: true,
      caret: "initial",
    });
    await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
    await roundDetails(page, `Food plan ${width}`);
    await page.getByRole("searchbox", { name: "Search households" }).fill("HH-0001");
    await page.getByRole("checkbox", { name: "Lantern household", exact: true }).check();
    await page.getByRole("button", { name: "Clear search" }).click();
    await fits(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `build/distributions-${width}-households.png`,
      fullPage: true,
      caret: "initial",
    });
    await page.getByRole("link", { name: "Review distribution" }).click();
    await expect(page).toHaveURL(/step=review$/);
    await expect(
      page.getByRole("heading", { name: "Selected households", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Edit round details" }).click();
    await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue(
      `Food plan ${width}`,
    );
    await page
      .getByRole("textbox", { name: "Round name", exact: true })
      .fill(`Updated plan ${width}`);
    await page.getByRole("button", { name: "Continue to households" }).click();
    await page.getByRole("button", { name: "Show selected households" }).click();
    await expect(
      page.getByRole("checkbox", { name: "Lantern household", exact: true }),
    ).toBeChecked();
    await page.getByRole("link", { name: "Review distribution" }).click();
    await expect(page).toHaveURL(/step=review$/);
    await expect(
      page.getByRole("heading", { name: "Selected households", exact: true }),
    ).toBeVisible();
    await fits(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `build/distributions-${width}-review.png`,
      fullPage: true,
      caret: "initial",
    });
    await page.getByRole("button", { name: "Create distribution round", exact: true }).click();
    await expect(page).toHaveURL(/\/distributions$/);
    await page.getByRole("link", { name: `Updated plan ${width}` }).click();
    await count(page, "Assigned households", 1);
    await count(page, "Pending pickups", 1);
    await page.getByRole("link", { name: "Back to distributions" }).click();
    await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue("");
    await roundDetails(page, "Second plan");
    await expect(
      page.getByRole("status").filter({ hasText: "0 households selected" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Review distribution" }).click();
    await expect(page).toHaveURL(/step=review$/);
    await expect(
      page.getByRole("heading", { name: "Selected households", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Create distribution round", exact: true }).click();
    await page.getByRole("link", { name: "Second plan", exact: true }).click();
    await count(page, "Assigned households", 0);
    await fits(page);
  });
}

test("sidebar regression, browser history, drafts, assignment and pickup history", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Emergency Family Assistance" }).click();
  await page.getByRole("link", { name: "Assign beneficiaries" }).click();
  await page.getByRole("searchbox", { name: "Search households" }).fill("HH-0001");
  await page.getByRole("checkbox", { name: "Lantern household", exact: true }).check();
  await page.getByRole("button", { name: "Review assignments" }).click();
  await page.getByRole("button", { name: "Confirm assignments" }).click();
  await count(page, "Assigned households", 41);
  await count(page, "Completed pickups", 26);
  await count(page, "Pending pickups", 15);
  await page.getByRole("link", { name: "Assign beneficiaries" }).click();
  await openModule(page, "Dashboard");
  await openModule(page, "Distributions");
  await expect(page).toHaveURL(/\/distributions$/);
  await expect(
    page.getByRole("link", { name: "Create distribution round", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Emergency Family Assistance" }).click();
  await count(page, "Assigned households", 41);
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Distributions", exact: true, level: 1 }),
  ).toBeVisible();
  await page.goForward();
  await count(page, "Assigned households", 41);
  await page.getByRole("link", { name: "Back to distributions" }).click();
  await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
  await roundDetails(page, "Resumable plan");
  await page.getByRole("checkbox", { name: /Select all eligible on this page/ }).check();
  await page.getByRole("link", { name: "Back to distributions" }).click();
  await openModule(page, "Dashboard");
  await openModule(page, "Distributions");
  await page.getByRole("link", { name: "Continue draft" }).click();
  await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue(
    "Resumable plan",
  );
  await page.getByRole("button", { name: "Continue to households" }).click();
  await expect(page.getByRole("status").filter({ hasText: /households selected/ })).not.toHaveText(
    "0 households selected",
  );
  await page.goBack();
  await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue(
    "Resumable plan",
  );
  await page.goForward();
  await expect(page.getByRole("link", { name: "Review distribution" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("link", { name: "Continue draft" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Resumable plan", exact: true })).toHaveCount(0);
});

test("keyboard planning validates required details and keeps selection operable", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
  await page.getByRole("button", { name: "Continue to households" }).click();
  const name = page.getByRole("textbox", { name: "Round name", exact: true });
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.type("Keyboard plan");
  await page.getByLabel(/^Distribution date/).fill("2026-12-10");
  await name.focus();
  await page.keyboard.press("Enter");
  const search = page.getByRole("searchbox", { name: "Search households" });
  await search.focus();
  await page.keyboard.type("HH-0001");
  const checkbox = page.getByRole("checkbox", { name: "Lantern household", exact: true });
  await checkbox.focus();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
  await page.getByRole("link", { name: "Review distribution", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Create distribution round", level: 1 }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Cancel", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/distributions$/);
  await expect(page.getByRole("link", { name: "Keyboard plan", exact: true })).toHaveCount(0);
});
