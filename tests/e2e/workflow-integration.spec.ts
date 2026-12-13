import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.AIDLEDGER_DISTRIBUTION_UI_TEST, "Requires isolated loopback fixtures.");

async function signIn(page: Page, role = "coordinator") {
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

async function seed(page: Page, zeroPickups = false, status = "active") {
  const response = await page.request.post("http://127.0.0.1:54329/__test__/assignment-round", {
    data: { workflow: true, zeroPickups, status },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as { id: string; name: string };
}

async function totals(page: Page, values: number[]) {
  for (const [index, label] of [
    "Assigned households",
    "Completed pickups",
    "Pending pickups",
  ].entries()) {
    await expect(
      page
        .locator("dl > div")
        .filter({
          has: page.locator("dt", { hasText: label }),
        })
        .locator("dd"),
    ).toHaveText(String(values[index]));
  }
}

for (const width of [360, 1440]) {
  test(`persisted fixture totals 10/6/4 survive reload at ${width}px`, async ({ page }) => {
    await signIn(page);
    const round = await seed(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/distributions/" + round.id);
    await totals(page, [10, 6, 4]);
    await page.reload();
    await totals(page, [10, 6, 4]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole("link", { name: "Verify pickups", exact: true }).click();
    await expect(page.getByLabel("Active distribution round")).toHaveValue(round.id);
  });
}

test("zero pickups remain ten pending", async ({ page }) => {
  await signIn(page);
  const round = await seed(page, true);
  await page.goto("/distributions/" + round.id);
  await totals(page, [10, 0, 10]);
});

test("completed rounds have no pickup shortcut", async ({ page }) => {
  await signIn(page);
  const round = await seed(page, false, "completed");
  await page.goto("/distributions/" + round.id);
  await totals(page, [10, 6, 4]);
  await expect(page.getByRole("link", { name: "Verify pickups" })).toHaveCount(0);
});

test("volunteers and guests cannot open coordinator totals", async ({ page }) => {
  const round = await seed(page);
  await page.goto("/distributions/" + round.id);
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, "volunteer");
  await page.goto("/distributions/" + round.id);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(round.name)).toHaveCount(0);
  await page.goto("/reports");
  await expect(page).toHaveURL(/\/dashboard$/);
});
