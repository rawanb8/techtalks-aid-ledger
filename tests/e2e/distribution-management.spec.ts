import { expect, test, type Page, type Locator } from "@playwright/test";
import { ROUTES, assignmentHref, distributionHref } from "../../src/config/routes";

test.skip(
  !process.env.AIDLEDGER_DISTRIBUTION_UI_TEST,
  "Run with playwright.distributions.config.ts and the local auth fixture.",
);

async function openModule(page: Page, name: "Dashboard" | "Distributions" | "Duplicate Reviews") {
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
  const href = {
    Dashboard: ROUTES.dashboard,
    Distributions: ROUTES.distributions,
    "Duplicate Reviews": ROUTES.duplicates,
  }[name];
  await expect(page).toHaveURL(new RegExp(`${href}$`));
}
async function roundDetails(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Round name", exact: true }).fill(name);
  await page.getByLabel(/^Distribution date/).fill("2026-12-10");
  await page.getByRole("button", { name: "Review distribution" }).click();
  await expect(page.getByRole("button", { name: "Create empty round" })).toBeVisible();
}

async function submitCreation(page: Page, name: "Create empty round" | "Retry same creation") {
  const [response] = await Promise.all([
    page.waitForResponse(
      (result) =>
        result.url().endsWith("/functions/v1/create-distribution") &&
        result.request().method() === "POST",
    ),
    page.getByRole("button", { name }).click(),
  ]);
  return response;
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

async function unobscured(control: Locator) {
  await expect
    .poll(() =>
      control.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return hit === element || (hit !== null && element.contains(hit));
      }),
    )
    .toBe(true);
}
async function stressHouseholdLabel(page: Page, label: Locator, width: number) {
  // Layout-only stress fixture; restore text before interacting with React state.
  // Actual long-name selection/confirmation is covered with injected unit fixtures.
  const original = await label.textContent();
  try {
    await label.evaluate(
      (element, value) => {
        element.textContent = value;
      },
      `Household${"x".repeat(140)}`,
    );
    await fits(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `build/distributions-${width}-long-household.png`,
      fullPage: true,
      caret: "initial",
    });
  } finally {
    await label.evaluate((element, value) => {
      element.textContent = value;
    }, original);
  }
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

for (const width of [360, 390, 768, 1024, 1440]) {
  test(`protected creation and responsive assignment layout at ${width}px`, async ({ page }) => {
    const longRoundName = `Updated${width}${"x".repeat(130)}`;
    await page.setViewportSize({ width, height: 1000 });
    await fits(page);
    await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
    await expect(
      page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByText("Create round", { exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("This round will initially contain no households.")).toBeVisible();
    await roundDetails(page, `Food plan ${width}`);
    await page.getByRole("button", { name: "Edit round details" }).click();
    await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue(
      `Food plan ${width}`,
    );
    await roundDetails(page, longRoundName);
    await fits(page);

    const response = await submitCreation(page, "Create empty round");
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON()).toEqual({
      name: longRoundName,
      distribution_date: "2026-12-10",
      beneficiary_ids: [],
    });
    expect(await response.request().headerValue("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/i);
    const body = await response.json();
    const receipt = page.getByRole("region", { name: "Distribution creation receipt" });
    await expect(receipt.getByText(body.data.round.id, { exact: true })).toBeVisible();
    await expect(receipt.getByText(longRoundName, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/distributions\/new$/);
    await fits(page);
    await page.getByRole("button", { name: "Create another round" }).click();
    await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue("");

    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("link", { name: "Emergency Family Assistance", exact: true }).click();
    await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search households" }).fill("HH-0001");
    await page.getByRole("checkbox", { name: "Lantern household", exact: true }).check();
    await page.getByRole("button", { name: "Clear search" }).click();
    const rows = page.getByRole("list", { name: "Household results" });
    await rows.getByRole("listitem").last().scrollIntoViewIfNeeded();
    const firstEligible = rows.locator('input[type="checkbox"]:enabled').first();
    await firstEligible.focus();
    await unobscured(firstEligible);
    const topbar = await page
      .getByRole("button", { name: "Toggle navigation" })
      .locator("..")
      .boundingBox();
    const toolbar = await page
      .getByRole("complementary", { name: "Selection summary" })
      .boundingBox();
    expect(toolbar!.y).toBeGreaterThanOrEqual(topbar!.y + topbar!.height - 1);
    await stressHouseholdLabel(page, rows.locator("label").first(), width);
  });
}

test("protected creation keeps the draft after an API-05 rejection", async ({ page }) => {
  await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
  await roundDetails(page, "Rejected protected plan");
  expect((await submitCreation(page, "Create empty round")).status()).toBe(400);
  await expect(
    page.getByRole("alert").filter({ hasText: "Round creation was rejected" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit round details" }).click();
  await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue(
    "Rejected protected plan",
  );
  await expect(page.getByLabel(/^Distribution date/)).toHaveValue("2026-12-10");
  await expect(page.getByRole("region", { name: "Distribution creation receipt" })).toHaveCount(0);
});

test("a rejected retry cannot unlock a fresh creation after an unknown response", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
  await roundDetails(page, "Recover protected plan");
  const first = await submitCreation(page, "Create empty round");
  expect(first.status()).toBe(503);
  await expect(page.getByText("Creation could not be confirmed")).toBeVisible();
  const rejected = await submitCreation(page, "Retry same creation");
  expect(rejected.status()).toBe(429);
  await expect(page.getByText("The original creation is still unresolved")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create empty round" })).toHaveCount(0);
  const replay = await submitCreation(page, "Retry same creation");
  expect(replay.status()).toBe(200);
  const key = await first.request().headerValue("Idempotency-Key");
  expect(key).toBeTruthy();
  for (const response of [rejected, replay]) {
    expect(await response.request().headerValue("Idempotency-Key")).toBe(key);
    expect(response.request().postDataJSON()).toEqual(first.request().postDataJSON());
  }
  await expect(page.getByText("Original creation confirmed")).toBeVisible();
  await expect(page).toHaveURL(/\/distributions\/new$/);
});

test("sidebar regression, browser history, drafts, assignment and pickup history", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Emergency Family Assistance" }).click();
  await expect(page).toHaveURL(new RegExp(`${distributionHref("demo-round-2")}$`));
  const roundHref = new URL(page.url()).pathname;
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByText("Round details", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("link", { name: "Assign beneficiaries" }).click();
  await expect(crumbs.getByRole("link", { name: "Round details" })).toHaveAttribute(
    "href",
    roundHref,
  );
  await expect(crumbs.getByText("Assign beneficiaries", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await crumbs.getByRole("link", { name: "Round details" }).click();
  await expect(page).toHaveURL(new RegExp(`${roundHref}$`));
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
  await openModule(page, "Duplicate Reviews");
  await expect(page.getByRole("heading", { name: "Duplicate Reviews", exact: true })).toBeVisible();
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
  await openModule(page, "Dashboard");
  await openModule(page, "Duplicate Reviews");
  await openModule(page, "Distributions");
  await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
  await expect(page.getByRole("button", { name: "Create empty round" })).toBeVisible();
  await page.getByRole("button", { name: "Edit round details" }).click();
  await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue(
    "Resumable plan",
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("link", { name: "Resumable plan", exact: true })).toHaveCount(0);
});

for (const role of ["coordinator", "volunteer"] as const) {
  test(`shared navigation, registration shell and logout for ${role}`, async ({
    page,
    context,
  }) => {
    const navigationDiagnostics: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("uncached data")) navigationDiagnostics.push(message.text());
    });
    const response = await page.request.post(`http://127.0.0.1:54329/auth/v1/token?role=${role}`);
    const session = await response.json();
    await context.clearCookies();
    await context.addCookies([
      {
        name: "sb-127-auth-token",
        value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
        url: "http://localhost:3100",
        sameSite: "Lax",
      },
    ]);
    await page.goto(ROUTES.dashboard);
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(nav.getByRole("link")).toHaveCount(role === "coordinator" ? 8 : 5);
    await expect(
      nav.getByRole("link", { name: "Register household", exact: true }),
    ).toHaveAttribute("href", ROUTES.registerHousehold);
    await expect(nav.getByRole("link", { name: "Scan QR code", exact: true })).toHaveAttribute(
      "href",
      ROUTES.verify,
    );
    if (role === "coordinator") {
      await expect(page.getByRole("link", { name: "Plan a round" })).toBeVisible();
      for (const [label, href] of [
        ["Beneficiaries", ROUTES.beneficiaries],
        ["Duplicate Reviews", ROUTES.duplicates],
        ["Distributions", ROUTES.distributions],
        ["QR Verification", ROUTES.verify],
        ["Reports", ROUTES.reports],
        ["Dashboard", ROUTES.dashboard],
      ] as const) {
        await nav.getByRole("link", { name: label, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`${href}$`));
        await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute(
          "aria-current",
          "page",
        );
      }
    } else {
      for (const href of [
        ROUTES.duplicates,
        ROUTES.distributions,
        ROUTES.newDistribution,
        distributionHref("demo-round-1"),
        assignmentHref("demo-round-1"),
        ROUTES.reports,
      ]) {
        await page.goto(href);
        await expect(page).toHaveURL(new RegExp(`${ROUTES.dashboard}$`));
      }
    }
    await nav.getByRole("link", { name: "Register household", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Register household", exact: true }),
    ).toBeVisible();
    await expect(nav).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Toggle navigation" })).toHaveCount(1);
    await expect(page.getByRole("main")).toHaveCount(1);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: "Beneficiaries", exact: true })).toHaveAttribute(
      "href",
      ROUTES.beneficiaries,
    );
    await expect(crumbs.getByText("Register household", { exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const toggle = page.getByRole("button", { name: "Toggle navigation" });
    await toggle.click();
    await expect(nav.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute(
      "title",
      "Dashboard",
    );
    await toggle.click();
    await page.screenshot({
      path: `build/navigation-${role}-registration-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await toggle.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog", { name: "Navigation menu" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Close navigation menu" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await toggle.click();
    await drawer.getByRole("link", { name: "Scan QR code", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${ROUTES.verify}$`));
    await expect(drawer).toHaveCount(0);
    await toggle.click();
    await drawer.getByRole("link", { name: "Register household", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${ROUTES.registerHousehold}$`));
    await expect(
      page.getByRole("heading", { name: "Register household", exact: true }),
    ).toBeVisible();
    await fits(page);
    await page.screenshot({
      path: `build/navigation-${role}-registration-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page
      .getByRole("button", { name: `Demo ${role === "coordinator" ? "Coordinator" : "Volunteer"}` })
      .click();
    await page.getByRole("button", { name: "Log out", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${ROUTES.login}$`));
    for (const href of [
      ROUTES.dashboard,
      ROUTES.registerHousehold,
      assignmentHref("demo-round-1"),
    ]) {
      await page.goto(href);
      await expect(page).toHaveURL(new RegExp(`${ROUTES.login}$`));
    }
    expect(navigationDiagnostics).toEqual([]);
  });
}

test("keyboard planning validates required details and keeps selection operable", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
  await page.getByRole("button", { name: "Review distribution" }).click();
  const name = page.getByRole("textbox", { name: "Round name", exact: true });
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.type("Keyboard plan");
  await page.getByLabel(/^Distribution date/).fill("2026-12-10");
  await name.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Create empty round" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Edit round details" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Cancel", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/distributions$/);
  await expect(page.getByRole("link", { name: "Keyboard plan", exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: "Emergency Family Assistance", exact: true }).click();
  await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search households" });
  await search.focus();
  await page.keyboard.type("HH-0001");
  const checkbox = page.getByRole("checkbox", { name: "Lantern household", exact: true });
  await checkbox.focus();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
  await page.getByRole("button", { name: "Review assignments", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Confirm assignments", exact: true }),
  ).toBeEnabled();
});

test("navigation remains available while a distribution page is loading", async ({ page }) => {
  await page.request.post("http://127.0.0.1:54329/__test__/pause-page-auth");
  try {
    const transition = page
      .getByRole("link", { name: "Create distribution round", exact: true })
      .click();
    await expect(page.getByRole("status").filter({ hasText: "Loading..." })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Toggle navigation" })).toBeEnabled();
    await page.request.post("http://127.0.0.1:54329/__test__/resume-page-auth");
    await transition;
    await expect(page.getByRole("form", { name: "Round details" })).toBeVisible();
  } finally {
    await page.request.post("http://127.0.0.1:54329/__test__/resume-page-auth");
  }
});

test("unavailable IDs and empty search, eligibility and review states offer recovery", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ["/distributions/unavailable", "/distributions/unavailable/assign"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Round not available" })).toBeFocused();
    await page.getByRole("link", { name: "Back to distributions" }).click();
    await expect(page).toHaveURL(/\/distributions$/);
  }
  await page.getByRole("searchbox", { name: "Search rounds" }).fill("No such distribution");
  await expect(page.getByText("No rounds match", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("link", { name: "Emergency Family Assistance", exact: true }).click();
  await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search households" });
  await search.fill("No such household");
  await expect(page.getByText("No households match", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Show all households" }).click();
  await search.fill("HH-0004");
  await expect(
    page.getByRole("status").filter({ hasText: "No eligible households in these results." }),
  ).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Cloud household", exact: true })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Select all eligible matching results/ }),
  ).toBeDisabled();
  await search.fill("HH-0001");
  await page.getByRole("checkbox", { name: "Lantern household", exact: true }).check();
  await page.getByRole("button", { name: "Review assignments", exact: true }).click();
  await page.getByRole("button", { name: /^Remove Lantern household/ }).click();
  await expect(page.getByRole("status")).toHaveText(
    "No households selected. Return to selection to choose households.",
  );
  await expect(page.getByRole("button", { name: "Confirm assignments" })).toBeDisabled();
  await page.getByRole("button", { name: "Back to selection" }).click();
  await expect(search).toBeFocused();
  await page.getByRole("button", { name: "Back to round", exact: true }).click();
  await count(page, "Assigned households", 40);
  await count(page, "Completed pickups", 26);
  await fits(page);
});
