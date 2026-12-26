import { defineConfig } from '@playwright/test';
import './scripts/env';

const port = 3200;
const url = `http://localhost:${port}`;

// The installed Chrome is used (also on GitHub's runners), so there is no browser to download.
// The server is the development one: without an email provider it is the only one that runs.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: { baseURL: url, channel: 'chrome', locale: 'en-GB', timezoneId: 'Europe/Madrid', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: {
    command: `npx next dev -p ${port}`,
    url: `${url}/api/health`,
    timeout: 120_000,
    env: { BETTER_AUTH_URL: url, PAGOS_SIMULADOS: 'si', RESEND_API_KEY: '', STRIPE_SECRET_KEY: '' },
  },
});
