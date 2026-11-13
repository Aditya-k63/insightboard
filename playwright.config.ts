import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests.
 *
 * These are intentionally *not* part of `npm test`: they need a running
 * server, a migrated and seeded database, and a browser binary. Run them with
 * `npm run test:e2e` after `npx playwright install chromium`.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // `npm run start` serves the regular build, which includes the static
    // assets the charts need. The standalone bundle (used by the Docker
    // image) keeps them in a separate directory and would need them copied
    // in first, so it is not used here.
    command: 'npm run start',
    url: 'http://localhost:3000/api/health',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
