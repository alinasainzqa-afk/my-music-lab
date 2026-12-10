import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run against the dev server in Microsoft Edge (installed with Windows), so no
 * Playwright browser download is needed. Use `--project=chromium` after `npx playwright install chromium`
 * on machines without Edge.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5179', trace: 'retain-on-failure', viewport: { width: 1440, height: 900 } },
  projects: [
    { name: 'edge', use: { channel: 'msedge' } },
    { name: 'chromium', use: { browserName: 'chromium' } },
  ],
  globalSetup: './e2e/global-setup.ts',
});
