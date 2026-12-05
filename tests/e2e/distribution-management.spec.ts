import { expect, test, type Page } from "@playwright/test";
import { ROUTES, assignmentHref, distributionHref } from "../../src/config/routes";

test.skip(
  !process.env.AIDLEDGER_DISTRIBUTION_UI_TEST,
  "Use playwright.distributions.config.ts with the loopback fixture.",
);
async function fits(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}
async function fillDetails(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Round name", exact: true }).fill(name);
  await page.getByLabel(/^Distribution date/).fill("2024-02-29");
  await expect(
    page.getByText("This date is in the past. You can still create this round."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue to households" }).click();
  await expect(
    page.getByText(/Household selection is awaiting the live picker integration/),
  ).toBeVisible();
  await page.getByRole("link", { name: "Review distribution", exact: true }).click();
}
test.beforeEach(async ({ page, context }) => {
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
  test(`protected empty creation and authoritative readback at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
    await page.getByRole("button", { name: "Continue to households" }).click();
    await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toBeFocused();
    const name = `Winter synthetic ${width}`;
    await fillDetails(page, name);
    await fits(page);
    const response = page.waitForResponse(
      (res) =>
        res.url().endsWith("/functions/v1/create-distribution") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Create distribution round", exact: true }).click();
    const committed = await response;
    expect(committed.status()).toBe(201);
    const receipt = await committed.json();
    expect(receipt.data.round.status).toBe("planned");
    await expect(page).toHaveURL(`/distributions/${receipt.data.round.id}`);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.getByText("No households assigned yet")).toBeVisible();
    await fits(page);
    expect(
      await page.evaluate(() =>
        Object.keys(sessionStorage).filter((key) => key.startsWith("aidledger:pending-create:")),
      ),
    ).toEqual([]);
    await page.getByRole("link", { name: "Back to distributions" }).click();
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  });
}

test("lost commit response retains the original key and replays safely", async ({ page }) => {
  const requests: Array<{ key: string | undefined; body: unknown }> = [];
  await page.route("**/functions/v1/create-distribution", async (route) => {
    requests.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    if (requests.length === 1) {
      await route.fetch();
      await route.abort("connectionfailed");
    } else await route.continue();
  });
  await page.getByRole("link", { name: "Create distribution round", exact: true }).click();
  await fillDetails(page, "Synthetic uncertain round");
  await page.getByRole("button", { name: "Create distribution round", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Reconcile distribution creation" }),
  ).toBeVisible();
  const replay = page.waitForResponse(
    (res) => res.url().endsWith("/functions/v1/create-distribution") && res.status() === 200,
  );
  await page.getByRole("button", { name: "Retry original request" }).click();
  expect((await (await replay).json()).data.replayed).toBe(true);
  await expect(
    page.getByRole("heading", { name: "Synthetic uncertain round", exact: true }),
  ).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
});

test("refresh with opaque marker blocks new creation until explicit review", async ({ page }) => {
  await page.goto("/distributions/new");
  await page.getByRole("form", { name: "Round details" }).waitFor();
  await page.evaluate(() =>
    sessionStorage.setItem(
      "aidledger:pending-create:11111111-1111-4111-8111-111111111111",
      crypto.randomUUID(),
    ),
  );
  await page.reload();
  const start = page.getByRole("button", { name: "Start a new creation after review" });
  await expect(start).toBeDisabled();
  await expect(page.getByRole("button", { name: "Retry original request" })).toHaveCount(0);
  await page.getByRole("checkbox").check();
  await start.click();
  await expect(page.getByRole("form", { name: "Round details" })).toBeVisible();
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
