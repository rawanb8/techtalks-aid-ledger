import { defineConfig } from "@playwright/test";
import distribution from "./playwright.distributions.config";
process.env.AIDLEDGER_REGISTRATION_UI_TEST = "1";
export default defineConfig({
  ...distribution,
  testMatch: [
    "sprint5-acceptance.spec.ts",
    "pickup-verification.spec.ts",
    "workflow-integration.spec.ts",
  ],
  outputDir: "build/sprint5-browser-results",
  projects: [
    { name: "coordinator" },
    { name: "volunteer", testMatch: ["sprint5-acceptance.spec.ts", "pickup-verification.spec.ts"] },
  ],
});
