import { defineConfig } from "@playwright/test";
import performance from "./playwright.performance.config";
export default defineConfig({
  ...performance,
  testMatch: "auth-navigation.spec.ts",
  projects: [{ name: "coordinator" }, { name: "volunteer" }],
});
