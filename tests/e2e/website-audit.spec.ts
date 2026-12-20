import { expect, test, type Page } from "@playwright/test";

// Registration receipts contain QR identifiers. Capture only explicit directory images.
test.use({ screenshot: "off", trace: "off" });

async function signIn(page: Page, role: string) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Work email" }).fill(`${role}@example.test`);
  await page.getByRole("textbox", { name: /^Password/ }).fill("synthetic-audit-only");
  await page.getByRole("button", { name: "Enter workspace" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: /Every household counted once/ })).toBeVisible();
}

async function logout(page: Page, role: string) {
  await page.getByRole("button", { name: new RegExp(`Demo ${role}`, "i") }).click();
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
}

for (const width of [375, 390, 768, 1024, 1440]) {
  test(`settled pages, role controls and navigation at ${width}px`, async ({ page }, info) => {
    const role = info.project.name;
    await page.setViewportSize({ width, height: 1000 });
    await signIn(page, role);
    await expect(page.getByRole("link", { name: "Browse households", exact: true })).toBeVisible();
    await expect(page.getByText("No registrations yet", { exact: true })).toHaveCount(0);
    const activity = page.getByRole("link", {
      name: role === "coordinator" ? "View distribution rounds" : "Verify a pickup",
      exact: true,
    });
    await activity.click();
    await expect(page).toHaveURL(role === "coordinator" ? /\/distributions$/ : /\/verify$/);

    const seed = await page.request.post("http://127.0.0.1:54329/__test__/assignment-round", {
      data: { status: "planned" },
    });
    const round = await seed.json();
    const closed = await page.request.post("http://127.0.0.1:54329/__test__/assignment-round", {
      data: { status: "completed", workflow: true },
    });
    const historical = await closed.json();
    const routes = [
      "/dashboard",
      "/beneficiaries",
      "/beneficiaries/register",
      "/verify",
      "/distributions",
      "/distributions/new",
      `/distributions/${round.id}`,
      `/distributions/${round.id}/assign`,
      `/distributions/${historical.id}/pickup-status`,
      "/duplicates",
      "/reports",
      `/reports?round_id=${historical.id}`,
    ];
    for (const path of routes) {
      await page.goto(path);
      await expect(page.locator("main h1:visible").first()).toBeVisible();
      // Wait for authoritative async reads, not a transient loading screenshot.
      await expect(page.getByText("Just a moment, please.", { exact: true })).toHaveCount(0);
      if (role === "volunteer" && !routes.slice(0, 4).includes(path)) {
        await expect(page).toHaveURL(/\/dashboard$/);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        path,
      ).toBe(true);
      expect(await page.title(), path).not.toContain("| AidLedger | AidLedger");
      await expect(page.getByText("Application error", { exact: false })).toHaveCount(0);
      if (path === "/beneficiaries") {
        await expect(
          page.getByRole("heading", { name: "Assignment household 001", exact: true }),
        ).toBeVisible();
        const lifecycle = page.getByRole("button", { name: "Deactivate household", exact: true });
        if (role === "coordinator") await expect(lifecycle.first()).toBeVisible();
        else await expect(lifecycle).toHaveCount(0);
        if (role === "volunteer")
          await expect(page.getByText("Phone", { exact: true })).toHaveCount(0);
        await page.screenshot({
          path: `build/website-audit-${role}-${width}.png`,
          fullPage: false,
        });
      }
      if (path === "/verify") {
        await expect(
          page.getByRole("combobox", { name: "Active distribution round" }),
        ).toBeEnabled();
        await expect(
          page.getByText("Could not load active rounds. Refresh to try again.", { exact: true }),
        ).toHaveCount(0);
      }
    }
    await page.goto("/dashboard");
    const toggle = page.getByRole("button", { name: "Toggle navigation" });
    await expect(toggle).toHaveAttribute("aria-expanded", width >= 1024 ? "true" : "false");
    await toggle.click();
    if (width < 1024) {
      const drawer = page.getByRole("dialog", { name: "Navigation menu" });
      await expect(drawer).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Shift+Tab");
      expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    } else {
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
    }
    await page.context().clearCookies();
    await page.goto("/reports");
    await expect(page).toHaveURL(/\/login$/);
  });
}

test("logout clears preserved layout state across repeated actor switches", async ({
  page,
}, info) => {
  await signIn(page, info.project.name);
  await logout(page, info.project.name);
  const next = info.project.name === "coordinator" ? "volunteer" : "coordinator";
  await signIn(page, next);
  await logout(page, next);
  await signIn(page, next);
  await logout(page, next);
});

test("planned aid items persist, removal confirms and cancellation closes editing", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "coordinator", "Coordinator-only round management.");
  await signIn(page, "coordinator");
  const seed = await page.request.post("http://127.0.0.1:54329/__test__/assignment-round", {
    data: { status: "planned" },
  });
  const round = await seed.json();
  await page.goto(`/distributions/${round.id}`);
  await page.getByRole("button", { name: "Add aid item", exact: true }).click();
  await page.getByRole("textbox", { name: /^Item name/ }).fill("Synthetic parcel");
  await page.getByRole("spinbutton", { name: /^Quantity per household/ }).fill("2");
  await page.getByRole("button", { name: "Save aid item" }).click();
  await expect(page.getByRole("list", { name: "Stored aid items" })).toContainText(
    "2 per household",
  );
  await page.getByRole("button", { name: "Edit Synthetic parcel", exact: true }).click();
  await page.getByRole("spinbutton", { name: /^Quantity per household/ }).fill("3");
  await page.getByRole("button", { name: "Save aid item" }).click();
  await expect(page.getByRole("list", { name: "Stored aid items" })).toContainText(
    "3 per household",
  );
  await page.reload();
  await expect(page.getByRole("list", { name: "Stored aid items" })).toContainText(
    "3 per household",
  );
  await page.getByRole("button", { name: "Remove Synthetic parcel", exact: true }).click();
  await page.getByRole("button", { name: "Keep item", exact: true }).click();
  await expect(page.getByRole("list", { name: "Stored aid items" })).toContainText(
    "Synthetic parcel",
  );
  await page.getByRole("button", { name: "Remove Synthetic parcel", exact: true }).click();
  await page.getByRole("button", { name: "Confirm removal", exact: true }).click();
  await expect(page.getByText("No aid items yet.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel round", exact: true }).click();
  await page.getByRole("button", { name: "Keep round unchanged", exact: true }).click();
  await page.getByRole("button", { name: "Cancel round", exact: true }).click();
  await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
  await expect(
    page.getByText("Aid items are read-only after a round leaves the planned state.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Add aid item", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByText("Aid items are read-only after a round leaves the planned state.", {
      exact: true,
    }),
  ).toBeVisible();
});

test("long household and round names wrap on mobile", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 1000 });
  await signIn(page, info.project.name);
  const name = `Synthetic ${info.project.name} ` + "C".repeat(120);
  await page.goto("/beneficiaries/register");
  await page.getByRole("textbox", { name: "Family name" }).fill(name);
  await page.getByRole("textbox", { name: "Area", exact: true }).fill("Synthetic Audit District");
  await page.getByRole("checkbox", { name: "Data consent received" }).check();
  await page.getByRole("button", { name: "Preview duplicate check" }).click();
  await page.getByRole("button", { name: "Continue to confirmation" }).click();
  await page.getByRole("button", { name: "Register household", exact: true }).click();
  await expect(page.getByText("Household registered", { exact: true })).toBeVisible();
  // Do not persist an image of the receipt's QR.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await page.goto("/beneficiaries");
  await page.getByRole("searchbox", { name: "Search beneficiaries" }).fill(name);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  if (info.project.name !== "coordinator") return;
  await page.goto("/distributions/new");
  await page.getByRole("textbox", { name: "Round name", exact: true }).fill(name);
  await page.getByLabel(/^Distribution date/).fill("2026-12-21");
  await page.getByRole("button", { name: "Review distribution" }).click();
  await page.getByRole("button", { name: "Create empty round" }).click();
  await page.getByRole("link", { name: "View stored round", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await page.getByRole("link", { name: "Assign beneficiaries", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Assign beneficiaries", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});
