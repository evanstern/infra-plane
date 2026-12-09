import { defineConfig, devices } from "@playwright/test";

// The walk runs against the demo stack, which must already be up:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The tests share one stack and change its state, so they run serially in one worker.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://localhost:8080",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
