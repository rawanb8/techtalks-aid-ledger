import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

test.use({ trace: "off", screenshot: "off" });
test("production navigation and confirmed aid-item readback", async ({ page }) => {
  const service = "http://127.0.0.1:54329";
  const auth = await page.request.post(service + "/auth/v1/token");
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: "base64-" + Buffer.from(JSON.stringify(await auth.json())).toString("base64url"),
      url: "http://localhost:3100",
    },
  ]);
  const seeded = await page.request.post(service + "/__test__/assignment-round", {
    data: { status: "planned" },
  });
  const round = await seeded.json();
  const samples: { workflow: string; ms: number; requests: Record<string, number> }[] = [];
  await page.goto("/dashboard");
  await expect(
    page.getByRole("link", { name: "View distribution rounds", exact: true }),
  ).toBeVisible();
  // One warmup, then five identical fresh page activations and five item writes.
  for (let index = -1; index < 5; index++) {
    await page.goto("/dashboard");
    await expect(
      page.getByRole("link", { name: "View distribution rounds", exact: true }),
    ).toBeVisible();
    await page.request.post(service + "/__test__/performance");
    let start = performance.now();
    await page.getByRole("link", { name: "View distribution rounds", exact: true }).click();
    await page.getByRole("link", { name: round.name, exact: true }).click();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll("button")].some(
          (button) => button.textContent === "Add aid item" && button.getClientRects().length > 0,
        ) &&
        [...document.querySelectorAll('ul[aria-label="Stored household assignments"]')].some(
          (list) => list.getClientRects().length > 0,
        ) &&
        !document.body.innerText.includes("Just a moment, please."),
    );
    if (index >= 0)
      samples.push({
        workflow: "navigate",
        ms: performance.now() - start,
        requests: await (await page.request.get(service + "/__test__/performance")).json(),
      });
    await page.getByRole("button", { name: "Add aid item", exact: true }).click();
    const name = `Synthetic performance parcel ${index}`;
    await page.getByRole("textbox", { name: /^Item name/ }).fill(name);
    await page.getByRole("spinbutton", { name: /^Quantity per household/ }).fill("2");
    await page.request.post(service + "/__test__/performance");
    start = performance.now();
    await page.getByRole("button", { name: "Save aid item", exact: true }).click();
    // RAF polling avoids assertion retry/backoff intervals quantizing the benchmark.
    await page.waitForFunction(
      (name) =>
        [...document.querySelectorAll("button")].some(
          (button) =>
            button.getAttribute("aria-label") === `Edit ${name}` &&
            button.getClientRects().length > 0,
        ) && !document.body.innerText.includes("Just a moment, please."),
      name,
    );
    if (index >= 0)
      samples.push({
        workflow: "save-item",
        ms: performance.now() - start,
        requests: await (await page.request.get(service + "/__test__/performance")).json(),
      });
  }
  await mkdir("build", { recursive: true });
  const label = process.env.AIDLEDGER_PERFORMANCE_LABEL ?? "sample";
  await writeFile(
    `build/performance-${label}.json`,
    JSON.stringify(
      {
        mode: "next start",
        upstreamDelayMs: Number(process.env.AIDLEDGER_PERFORMANCE_DELAY_MS ?? 0),
        samples,
      },
      null,
      2,
    ),
  );
});
