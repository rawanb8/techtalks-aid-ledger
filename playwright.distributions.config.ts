import { defineConfig } from "@playwright/test";

process.env.AIDLEDGER_DISTRIBUTION_UI_TEST = "1";
process.env.AIDLEDGER_QR_PICKUP_ENABLED = "1";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: [
    "distribution-management.spec.ts",
    "round-assignment.spec.ts",
    "workflow-integration.spec.ts",
  ],
  workers: 1,
  timeout: 120000,
  expect: { timeout: 15000 },
  outputDir: "build/distribution-browser-results",
  reporter: "list",
  use: {
    channel:
      process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === "win32" ? "chrome" : undefined),
    actionTimeout: 15000,
    baseURL: "http://localhost:3100",
    viewport: { width: 1440, height: 1000 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node tests/e2e/support/distribution-server.mjs",
    url: "http://localhost:3100/login",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
