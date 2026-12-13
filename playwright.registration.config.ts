import { defineConfig } from "@playwright/test";

// Local auth only. Registration responses are explicitly mocked by the browser suite.
process.env.AIDLEDGER_REGISTRATION_UI_TEST = "1";
process.env.AIDLEDGER_QR_PICKUP_ENABLED = "1";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: [
    "beneficiary-registration.spec.ts",
    "beneficiary-integration.spec.ts",
    "pickup-verification.spec.ts",
  ],
  workers: 1,
  timeout: 60000,
  expect: { timeout: 15000 },
  outputDir: "build/registration-browser-results",
  reporter: "list",
  projects: [{ name: "coordinator" }, { name: "volunteer" }],
  use: {
    channel:
      process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === "win32" ? "chrome" : "chromium"),
    actionTimeout: 15000,
    baseURL: "http://localhost:3100",
    viewport: { width: 1440, height: 1000 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    // Reuse the existing loopback fixture without changing distribution behavior.
    command: "node tests/e2e/support/distribution-server.mjs",
    url: "http://localhost:3100/login",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
