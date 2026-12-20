import { expect, test, type Page } from "@playwright/test";
import { ROUTES, assignmentHref, distributionHref } from "../../src/config/routes";

test.skip(
  !process.env.AIDLEDGER_DISTRIBUTION_UI_TEST,
  "Use playwright.distributions.config.ts with the loopback fixture.",
);

const storedRoundId = "40000000-0000-4000-8000-000000000001";
const storedRoundName = "Stored coastal relief";

async function openModule(page: Page, name: "Dashboard" | "Distributions") {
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
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}
async function fillDetails(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Round name", exact: true }).fill(name);
  await page.getByLabel(/^Distribution date/).fill("2024-02-29");
  await page.getByRole("button", { name: "Review distribution", exact: true }).click();
  await expect(page.getByText("The distribution date has already passed.")).toBeVisible();
}

test.beforeEach(async ({ page, context }) => {
  const reset = await page.request.post("http://127.0.0.1:54329/__test__/reset-creation");
  expect(reset.ok()).toBe(true);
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
  test(`protected empty creation and authoritative readback at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(ROUTES.newDistribution);
    await page.getByRole("button", { name: "Review distribution", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toBeFocused();
    const name = `Winter synthetic ${width}`;
    await fillDetails(page, name);
    await fits(page);
    const response = page.waitForResponse(
      (res) =>
        res.url().endsWith("/functions/v1/create-distribution") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Create empty round", exact: true }).click();
    const committed = await response;
    expect(committed.status()).toBe(201);
    const receipt = await committed.json();
    expect(receipt).toMatchObject({
      success: true,
      data: {
        round: { name, status: "planned" },
        added_count: 0,
        already_assigned_count: 0,
        rejected_count: 0,
        assignments: [],
        stats: { assigned: 0, completed: 0, pending: 0 },
        replayed: false,
      },
    });
    const storedRound = page.getByRole("link", { name: "View stored round" });
    await expect(storedRound).toHaveAttribute("href", distributionHref(receipt.data.round.id));
    await storedRound.click();
    await expect(page).toHaveURL(`/distributions/${receipt.data.round.id}`);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.getByText("No households assigned yet")).toBeVisible();
    await fits(page);
    expect(
      await page.evaluate(() =>
        Object.keys(sessionStorage).filter(
          (key) =>
            key.startsWith("aidledger:distribution-create:pending:") ||
            key.startsWith("aidledger:pending-create:"),
        ),
      ),
    ).toEqual([]);
    await page.getByRole("link", { name: "Back to distributions" }).click();
    // The authoritative list is paginated and sorted by date. The new round
    // need not be on its first page; search across the stored list to verify it.
    await page.getByRole("searchbox", { name: "Search rounds" }).fill(name);
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(1);
  });
}

test("lost commit response survives reload and replays safely", async ({ page }) => {
  const requests: Array<{ key: string | undefined; body: unknown }> = [];
  let committedRoundId: string | undefined;
  await page.route("**/functions/v1/create-distribution", async (route) => {
    requests.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    if (requests.length === 1) {
      const committed = await route.fetch();
      expect(committed.status()).toBe(201);
      committedRoundId = (await committed.json()).data.round.id;
      await route.abort("connectionfailed");
    } else await route.continue();
  });
  await page.goto(ROUTES.newDistribution);
  await fillDetails(page, "Synthetic uncertain round");
  await page.getByRole("button", { name: "Create empty round", exact: true }).click();
  await expect(page.getByText("Creation could not be confirmed", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Creation could not be confirmed", { exact: true })).toBeVisible();
  const replay = page.waitForResponse(
    (res) => res.url().endsWith("/functions/v1/create-distribution") && res.status() === 200,
  );
  await page.getByRole("button", { name: "Retry same creation" }).click();
  const recovered = await replay;
  expect(recovered.status()).toBe(200);
  expect((await recovered.json()).data).toMatchObject({
    replayed: true,
    round: { id: committedRoundId },
  });
  await page.getByRole("link", { name: "View stored round" }).click();
  await expect(
    page.getByRole("heading", { name: "Synthetic uncertain round", exact: true }),
  ).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  expect(requests[0]).toEqual(requests[1]);
  await page.goto(ROUTES.distributions);
  await page.getByRole("searchbox", { name: "Search rounds" }).fill("Synthetic uncertain round");
  await expect(page.getByRole("link", { name: "Synthetic uncertain round", exact: true })).toHaveCount(1);
});

test("refresh with opaque marker blocks new creation pending reconciliation", async ({ page }) => {
  await page.goto(ROUTES.newDistribution);
  await page.getByRole("form", { name: "Round details" }).waitFor();
  const marker = "aidledger:distribution-create:pending:11111111-1111-4111-8111-111111111111";
  const key = await page.evaluate((marker) => {
    const key = crypto.randomUUID();
    sessionStorage.setItem(marker, key);
    return key;
  }, marker);
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: "Creation blocked" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create empty round" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry same creation" })).toHaveCount(0);
  await openModule(page, "Distributions");
  await expect(page.getByRole("link", { name: storedRoundName, exact: true })).toBeVisible();
  await page.goto(ROUTES.newDistribution);
  await expect(page.getByRole("alert").filter({ hasText: "Creation blocked" })).toBeVisible();
  expect(await page.evaluate((marker) => sessionStorage.getItem(marker), marker)).toBe(key);
});

for (const width of [360, 390, 768, 1024, 1440]) {
  test(`protected creation and responsive authoritative details at ${width}px`, async ({
    page,
  }) => {
    const longRoundName = `Updated${width}${"x".repeat(130)}`;
    await page.setViewportSize({ width, height: 1000 });
    await fits(page);
    await page.goto(ROUTES.newDistribution);
    await expect(
      page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByText("Create round", { exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      page
        .getByRole("region", { name: "Protected distribution creation", exact: true })
        .getByText("Create a planned round, verify its stored details, then assign eligible households.", { exact: true }),
    ).toBeVisible();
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
    const storedRound = page.getByRole("link", { name: storedRoundName, exact: true });
    await expect(storedRound).toHaveAttribute("href", distributionHref(storedRoundId));
    await fits(page);
    await storedRound.click();
    await expect(page.getByRole("heading", { name: storedRoundName, exact: true })).toBeVisible();
    await expect(page.getByText("Stored household 01", { exact: true })).toBeVisible();
    await fits(page);
  });
}

test("protected creation keeps the draft after an API-05 rejection", async ({ page }) => {
  await page.goto(ROUTES.newDistribution);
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
  await page.goto(ROUTES.newDistribution);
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
  const { data } = await replay.json();
  const storedRound = page.getByRole("link", { name: "View stored round" });
  await expect(storedRound).toHaveAttribute("href", distributionHref(data.round.id));
  await storedRound.click();
  await expect(page.getByRole("heading", { name: "Recover protected plan" })).toBeVisible();
  await count(page, "Assigned households", 0);
  await count(page, "Completed pickups", 0);
  await count(page, "Pending pickups", 0);
  await page.getByRole("link", { name: "Back to distributions" }).click();
  await page.getByRole("searchbox", { name: "Search rounds" }).fill("Recover protected plan");
  await expect(page.getByRole("link", { name: "Recover protected plan" })).toHaveCount(1);
});

test("stored detail navigation preserves whole-round counts and opens protected assignment", async ({
  page,
}) => {
  await page.getByRole("link", { name: storedRoundName }).click();
  await expect(page).toHaveURL(new RegExp(distributionHref(storedRoundId) + "$"));
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByText("Round details", { exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("link", { name: "Assign beneficiaries" })).toHaveAttribute(
    "href",
    assignmentHref(storedRoundId),
  );
  await count(page, "Assigned households", 27);
  await count(page, "Completed pickups", 2);
  await count(page, "Pending pickups", 25);
  const pagination = page.getByRole("navigation", {
    name: "Stored household assignments pagination",
  });
  await pagination.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Stored household 27", { exact: true })).toBeVisible();
  await expect(page.getByText("Stored household 01", { exact: true })).toHaveCount(0);
  await count(page, "Assigned households", 27);
  await count(page, "Completed pickups", 2);
  await count(page, "Pending pickups", 25);
  await page.goBack();
  await expect(page.getByRole("link", { name: storedRoundName })).toBeVisible();
  await page.goForward();
  await count(page, "Assigned households", 27);
  await page.goto(assignmentHref(storedRoundId));
  await expect(page.getByRole("searchbox", { name: "Search households" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm assignments", exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Back to round", exact: true }).click();
  await expect(page).toHaveURL(distributionHref(storedRoundId));
  await count(page, "Assigned households", 27);
  await count(page, "Completed pickups", 2);
  await page.getByRole("link", { name: "Back to distributions" }).click();
  await expect(page.getByRole("link", { name: storedRoundName })).toBeVisible();
});

test("a protected draft survives client navigation and browser back", async ({ page }) => {
  await page.goto(ROUTES.newDistribution);
  await roundDetails(page, "Resumable plan");
  await openModule(page, "Distributions");
  await expect(page).toHaveURL(/\/distributions$/);
  await expect(page.getByRole("link", { name: "Resumable plan", exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Create empty round" })).toBeVisible();
  await page.getByRole("button", { name: "Edit round details" }).click();
  await expect(page.getByRole("textbox", { name: "Round name", exact: true })).toHaveValue(
    "Resumable plan",
  );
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
        if (href === ROUTES.duplicates) {
          await expect(
            page.getByRole("heading", { name: "Duplicate Reviews", exact: true }),
          ).toBeVisible();
        }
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
        distributionHref(storedRoundId),
        assignmentHref(storedRoundId),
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
      assignmentHref(storedRoundId),
    ]) {
      await page.goto(href);
      await expect(page).toHaveURL(new RegExp(`${ROUTES.login}$`));
    }
    expect(navigationDiagnostics).toEqual([]);
  });
}

test("keyboard planning validates required details and opens a stored round", async ({ page }) => {
  await page.goto(ROUTES.newDistribution);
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

  await page.getByRole("link", { name: storedRoundName }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: storedRoundName })).toBeVisible();
});

test("authoritative list shows a loading state and retries a failed request", async ({ page }) => {
  await openModule(page, "Dashboard");
  let releaseRequest!: () => void;
  const pending = new Promise<void>((resolve) => {
    releaseRequest = resolve;
  });
  await page.route(
    (url) => url.pathname === "/rest/v1/distribution_rounds",
    async (route) => {
      await pending;
      await route.fulfill({
        status: 400,
        headers: { "Access-Control-Allow-Origin": "http://localhost:3100" },
        json: { message: "Fixture read failure" },
      });
    },
  );
  try {
    await openModule(page, "Distributions");
    await expect(page.getByRole("status").filter({ hasText: "Loading..." })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
    await expect(page.getByRole("link", { name: storedRoundName })).toHaveCount(0);
  } finally {
    releaseRequest();
  }
  await expect(page.getByText("Distribution data could not be loaded. Try again.")).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("link", { name: storedRoundName })).toBeVisible();
});

test("invalid and missing stored IDs return to the authoritative list", async ({ page }) => {
  const details = page.getByRole("region", { name: "Distribution details" });
  for (const [id, message] of [
    ["demo-round-2", "This distribution link is invalid."],
    ["40000000-0000-4000-8000-000000000099", "Round not available"],
  ]) {
    await page.goto(distributionHref(id));
    await expect(details.getByText(message, { exact: true })).toBeVisible();
    await expect(details.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await page.getByRole("link", { name: "Back to distributions" }).click();
    await expect(page.getByRole("link", { name: storedRoundName })).toBeVisible();
  }
});

test("authoritative list filters, sorts and pages stored rounds", async ({ page }) => {
  const search = page.getByRole("searchbox", { name: "Search rounds" });
  const pagination = page.getByRole("navigation", { name: "Distribution rounds pagination" });
  await expect(pagination.getByRole("status")).toHaveText(/of 17 rounds/);
  await expect(
    page.getByRole("link", { name: "Create distribution round", exact: true }),
  ).toHaveAttribute("href", ROUTES.newDistribution);
  await pagination.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("link", { name: "Stored supply round 16" })).toBeVisible();
  await expect(page.getByRole("link", { name: storedRoundName })).toHaveCount(0);
  await expect(pagination.getByText("Page 2 of 2")).toBeVisible();
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("active");
  await expect(page.getByRole("link", { name: storedRoundName })).toBeVisible();
  await expect(pagination.getByRole("status")).toHaveText(/of 1 rounds?/);
  await search.fill("No such distribution");
  await expect(page.getByText("No rounds match", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(pagination.getByRole("status")).toHaveText(/of 17 rounds/);
  await page.getByRole("combobox", { name: "Sort rounds" }).selectOption("date-asc");
  await expect(page.getByRole("link", { name: "Stored supply round 16" })).toBeVisible();
  await expect(page.getByRole("link", { name: storedRoundName })).toHaveCount(0);
});

test("navigation remains available while a distribution page is loading", async ({ page }) => {
  await page.request.post("http://127.0.0.1:54329/__test__/pause-page-auth");

  try {
    const transition = page
      .getByRole("link", { name: "Stored coastal relief", exact: true })
      .click();

    await expect(page.getByRole("status").filter({ hasText: "Loading..." })).toBeVisible();

    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();

    await expect(page.getByRole("button", { name: "Toggle navigation" })).toBeEnabled();

    await page.request.post("http://127.0.0.1:54329/__test__/resume-page-auth");

    await transition;

    await expect(
      page.getByRole("heading", { name: "Stored coastal relief", exact: true }),
    ).toBeVisible();
  } finally {
    await page.request.post("http://127.0.0.1:54329/__test__/resume-page-auth");
  }
});
