import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env['CI']);
const baseURL = process.env['E2E_BASE_URL'] ?? 'http://127.0.0.1:5173';

/**
 * ADM-8 runs against the real Vue app, API and MySQL. Locally it reuses already-running servers; in CI Playwright starts
 * both and the fixture setup has already created the disposable super/admin/manager users.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: 0,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @aasb/api dev',
      url: 'http://127.0.0.1:8080/healthz',
      reuseExistingServer: !CI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'pnpm --filter @aasb/contracts build && pnpm --filter @aasb/web exec vite --host 127.0.0.1 --port 5173',
      url: baseURL,
      reuseExistingServer: !CI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
