import { defineConfig, devices } from '@playwright/test';

// End-to-end tests against the real GitHub Pages build (prerendered HTML + hydration + in-browser
// search), served the way Pages serves it. Build first: npm run build:pages
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}/below-the-surface/`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: `node scripts/serve-pages.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/below-the-surface/`, reuseExistingServer: !process.env.CI },
});
