import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

test.use({ trace: "off", screenshot: "off" });
test("fresh protected navigation and per-request authentication", async ({ page }, info) => {
  const service = "http://127.0.0.1:54329";
  const response = await page.request.post(service + "/auth/v1/token?role=" + info.project.name);
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: "base64-" + Buffer.from(JSON.stringify(await response.json())).toString("base64url"),
      url: "http://localhost:3100",
    },
  ]);
  const samples: { workflow: string; ms: number; requests: Record<string, number> }[] = [];
  const paths = info.project.name === "coordinator" ? ["/dashboard", "/reports"] : ["/dashboard"];
  for (const path of paths)
    for (let index = -1; index < 5; index++) {
      await page.request.post(service + "/__test__/performance");
      const start = performance.now();
      const result = await page.request.get(path);
      await result.body();
      expect(result.status()).toBe(200);
      expect(result.headers()["x-aidledger-verified-staff"]).toBeUndefined();
      expect(
        Object.keys(result.headers()).some((name) => name.startsWith("x-middleware-request-")),
      ).toBe(false);
      const requests = await (await page.request.get(service + "/__test__/performance")).json();
      // Fresh Auth is mandatory on each new HTTP request, even when deduplicated.
      expect(requests["GET /auth/v1/user"]).toBeGreaterThanOrEqual(1);
      if (process.env.AIDLEDGER_AUTH_HANDOFF_TEST === "1") {
        expect(requests["GET /auth/v1/user"]).toBe(1);
        expect(requests["GET /rest/v1/users"]).toBe(1);
      }
      if (index >= 0) samples.push({ workflow: path, ms: performance.now() - start, requests });
    }
  await page.goto("/dashboard");
  const target =
    info.project.name === "coordinator" ? "View distribution rounds" : "Browse households";
  await expect(page.getByRole("link", { name: target, exact: true })).toBeVisible();
  for (let index = -1; index < 5; index++) {
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: target, exact: true })).toBeVisible();
    await page.request.post(service + "/__test__/performance");
    const start = performance.now();
    await page.getByRole("link", { name: target, exact: true }).click();
    await page.waitForFunction(
      (heading) =>
        [...document.querySelectorAll("main h1")].some(
          (element) => element.textContent === heading && element.getClientRects().length > 0,
        ) && !document.body.innerText.includes("Just a moment, please."),
      info.project.name === "coordinator" ? "Distributions" : "Beneficiaries",
    );
    if (index >= 0)
      samples.push({
        workflow: "browser-navigation",
        ms: performance.now() - start,
        requests: await (await page.request.get(service + "/__test__/performance")).json(),
      });
  }
  if (info.project.name === "volunteer") {
    const denied = await page.request.get("/reports", { maxRedirects: 0 });
    expect(denied.status()).toBe(307);
    expect(denied.headers().location).toMatch(/\/dashboard$/);
  }
  await page.context().clearCookies();
  const guest = await page.request.get("/reports", {
    maxRedirects: 0,
    headers: { "x-aidledger-verified-staff": "forged" },
  });
  expect(guest.status()).toBe(307);
  expect(guest.headers().location).toMatch(/\/login$/);
  await mkdir("build", { recursive: true });
  await writeFile(
    `build/auth-navigation-${process.env.AIDLEDGER_PERFORMANCE_LABEL ?? "sample"}-${info.project.name}.json`,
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
