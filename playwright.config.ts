import { defineConfig, devices } from "@playwright/test";

// Runs against the production build (npm run console:build), served by `vite preview`.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:4173/", trace: "retain-on-failure" },
  webServer: {
    command: "npx vite preview --config console/vite.config.ts",
    url: "http://localhost:4173/",
    reuseExistingServer: true,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
