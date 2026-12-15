import { defineConfig, devices } from "@playwright/test";

// Runs against the production build (npm run console:build), served by `vite preview`. Never reuses a server already
// on the port: it could be serving another build. E2E_PORT picks another port when 4173 is taken.
const port = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}/`, trace: "retain-on-failure" },
  webServer: {
    command: `npx vite preview --config console/vite.config.ts --port ${port} --strictPort`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
