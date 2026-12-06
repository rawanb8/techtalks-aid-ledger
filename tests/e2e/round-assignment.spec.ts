import { expect, test, type Page } from "@playwright/test";

test.skip(
  !process.env.AIDLEDGER_DISTRIBUTION_UI_TEST,
  "Use the loopback distribution test configuration.",
);
const householdId = (n: number) => `a1290000-0000-4000-8000-${String(n).padStart(12, "0")}`;
test.beforeEach(async ({ page, context }) => {
  const session = await (await page.request.post("http://127.0.0.1:54329/auth/v1/token")).json();
  await context.addCookies([
    {
      name: "sb-127-auth-token",
      value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
      url: "http://localhost:3100",
      sameSite: "Lax",
    },
  ]);
});
async function openRound(page: Page, options: { status?: string; pickup?: boolean } = {}) {
  const round = await (
    await page.request.post("http://127.0.0.1:54329/__test__/assignment-round", { data: options })
  ).json();
  await page.goto(`/distributions/${round.id}`);
  await expect(page.getByRole("heading", { name: round.name, exact: true })).toBeVisible();
  return round as { id: string; name: string };
}
async function count(page: Page, label: string, expected: number) {
  await expect(
    page
      .locator("dl > div")
      .filter({ has: page.locator("dt", { hasText: label }) })
      .locator("dd"),
  ).toHaveText(String(expected));
}
for (const width of [360, 1440])
  test(`assigns tenth eligible household to an active round at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const round = await openRound(page);
    await count(page, "Assigned households", 9);
    await count(page, "Pending pickups", 9);
    await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
    await expect(
      page.getByRole("checkbox", { name: "Assignment household 001", exact: true }),
    ).toBeDisabled();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.getByRole("checkbox", { name: "Assignment household 010", exact: true }).check();
    await page.getByRole("button", { name: "Review assignments", exact: true }).click();
    const response = page.waitForResponse(
      (res) =>
        res.url().endsWith("/functions/v1/manage-round-assignment") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Confirm assignments", exact: true }).click();
    const confirmed = await response;
    expect(confirmed.status()).toBe(200);
    expect((await confirmed.json()).data).toMatchObject({
      added_count: 1,
      already_assigned_count: 0,
      stats: { assigned: 10, completed: 0, pending: 10 },
    });
    await expect(page).toHaveURL(`/distributions/${round.id}`);
    await count(page, "Assigned households", 10);
    await count(page, "Pending pickups", 10);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  });

test("pending review stays eligible across pages and existing pickups are preserved", async ({
  page,
}) => {
  const round = await openRound(page, { pickup: true });
  await count(page, "Completed pickups", 1);
  await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
  await page.getByRole("checkbox", { name: "Assignment household 010", exact: true }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const pending = page.getByRole("checkbox", { name: "Assignment household 029", exact: true });
  await expect(pending).toBeEnabled();
  await pending.check();
  await expect(
    page.getByRole("checkbox", { name: "Assignment household 030", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("checkbox", { name: "Assignment household 031", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Review assignments", exact: true }).click();
  await expect(page.getByText("2 households to assign", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm assignments", exact: true }).click();
  await expect(page).toHaveURL(`/distributions/${round.id}`);
  await count(page, "Assigned households", 11);
  await count(page, "Completed pickups", 1);
  await count(page, "Pending pickups", 10);
});

test("eligibility drift rejects the whole batch and retains the selection", async ({ page }) => {
  const round = await openRound(page);
  await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
  await page.getByRole("checkbox", { name: "Assignment household 010", exact: true }).check();
  await page.getByRole("checkbox", { name: "Assignment household 011", exact: true }).check();
  await page.getByRole("button", { name: "Review assignments", exact: true }).click();
  await page.request.post("http://127.0.0.1:54329/__test__/inactivate-household", {
    data: { id: householdId(11) },
  });
  await page.getByRole("button", { name: "Confirm assignments", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "No new assignments were saved",
  );
  await expect(
    page.getByRole("button", { name: /^Remove Assignment household 010/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Remove Assignment household 011/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(`/distributions/${round.id}`);
  await count(page, "Assigned households", 9);
});

test("lost assignment response is reconciled by reads without replaying the write", async ({
  page,
}) => {
  const round = await openRound(page);
  let writes = 0;
  await page.route("**/functions/v1/manage-round-assignment", async (route) => {
    writes++;
    await route.fetch();
    await route.abort("connectionfailed");
  });
  await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
  await page.getByRole("checkbox", { name: "Assignment household 010", exact: true }).check();
  await page.getByRole("button", { name: "Review assignments", exact: true }).click();
  await page.getByRole("button", { name: "Confirm assignments", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Confirm assignments", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Check stored assignments", exact: true }).click();
  await expect(page.getByText("0 households selected", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Assignment household 010", exact: true }),
  ).toBeDisabled();
  expect(writes).toBe(1);
  await page.getByRole("button", { name: "Back to round", exact: true }).click();
  await expect(page).toHaveURL(`/distributions/${round.id}`);
  await count(page, "Assigned households", 10);
});

test("completed rounds expose no assignment action and reject direct assignment navigation", async ({
  page,
}) => {
  const round = await openRound(page, { status: "completed" });
  await expect(page.getByRole("link", { name: "Assign beneficiaries", exact: true })).toHaveCount(
    0,
  );
  await page.goto(`/distributions/${round.id}/assign`);
  await expect(page.getByText(/Completed and cancelled rounds are read-only/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm assignments", exact: true })).toHaveCount(
    0,
  );
});

// HTTP/service fixtures only; 009_collectible_pending_totals tests the real review RPC.
test("duplicate confirmed after assignment leaves history but reduces collectible pending", async ({
  page,
}) => {
  const round = await openRound(page, { pickup: true });
  await count(page, "Assigned households", 9);
  await count(page, "Completed pickups", 1);
  await count(page, "Pending pickups", 8);
  await page.request.post("http://127.0.0.1:54329/__test__/confirm-duplicate", {
    data: { id: householdId(2) },
  });
  await page.reload();
  await count(page, "Assigned households", 9);
  await count(page, "Completed pickups", 1);
  await count(page, "Pending pickups", 7);
  const retained = page
    .getByRole("list", { name: "Stored household assignments" })
    .locator("li")
    .filter({ hasText: "Assignment household 002" });
  await expect(retained).toContainText("Ineligible for pickup");
  await expect(retained).not.toContainText("Pending pickup");
  await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "Assignment household 002", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Back to round", exact: true }).click();
  await expect(page).toHaveURL(`/distributions/${round.id}`);
  await count(page, "Pending pickups", 7);
  await count(page, "Completed pickups", 1);
});
