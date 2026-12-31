import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: ".",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://localhost:${PORT}`,
    httpCredentials: { username: "e2e", password: "pw" },
  },
  webServer: [
    { command: "node e2e/fake-github.mjs", cwd: "..", port: 4010, reuseExistingServer: false },
    {
      command: "pnpm run build && pnpm run start",
      cwd: "..",
      port: PORT,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        PORT: String(PORT),
        BASIC_AUTH_PASSWORD: "pw",
        GITHUB_TOKEN: "test-token",
        GITHUB_REPO: "acme/planning",
        GITHUB_API_URL: "http://localhost:4010",
        PUBLIC_BASE_URL: `http://localhost:${PORT}`,
        DATABASE_URL: "pglite:",
      },
    },
  ],
});
