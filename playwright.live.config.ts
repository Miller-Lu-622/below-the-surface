import { defineConfig, devices } from '@playwright/test';

// End-to-end tests against the full Docker stack in live mode (gateway, identity, content, search,
// progress, MongoDB, NATS, nginx). Start it first:
//   docker compose -f infra/docker-compose.yml up --build -d --wait
//   npm run test:live
// LIVE_URL defaults to the compose web front end.
process.env.LIVE_URL ??= 'http://localhost:8080/';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.live.spec.ts',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-live' }]] : 'list',
  use: { baseURL: process.env.LIVE_URL, trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
});
