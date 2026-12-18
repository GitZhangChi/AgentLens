import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.e2e.ts",
  use: {
    baseURL: "http://127.0.0.1:4329",
    channel: process.env.CI ? undefined : "chrome",
  },
  webServer: {
    command: "node tests/serve.ts",
    url: "http://127.0.0.1:4329",
    reuseExistingServer: false,
  },
});
