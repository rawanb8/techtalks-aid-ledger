import { defineConfig } from "@playwright/test";
import distribution from "./playwright.distributions.config";

process.env.AIDLEDGER_WEBSITE_AUDIT_FIXTURE = "1";
export default defineConfig({
  ...distribution,
  testMatch: "website-audit.spec.ts",
  outputDir: "build/website-audit-results",
  projects: [{ name: "coordinator" }, { name: "volunteer" }],
  webServer: {
    command: "node tests/e2e/support/distribution-server.mjs",
    url: "http://localhost:3100/login",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
