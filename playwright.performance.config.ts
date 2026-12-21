import { defineConfig } from "@playwright/test";
import audit from "./playwright.website-audit.config";
process.env.AIDLEDGER_PERFORMANCE_TEST = "1";
export default defineConfig({
  ...audit,
  testMatch: "performance.spec.ts",
  projects: [{ name: "production" }],
  outputDir: "build/performance-browser-results",
});
