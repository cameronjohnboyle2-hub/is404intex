// Public-site browser verification uses Playwright to exercise the built React application at local desktop and mobile viewport sizes.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'public-accessibility.spec.js',
  outputDir: 'node_modules/.cache/playwright-results',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: 'list',
  use: {
    browserName: 'chromium',
    baseURL: 'http://127.0.0.1:4185',
    headless: true,
    launchOptions: { channel: 'chrome' },
    viewport: { width: 1440, height: 1000 },
    trace: 'off',
    video: 'off',
  },
  webServer: [
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 4185 --outDir node_modules/.cache/accessibility-default-dist',
      url: 'http://127.0.0.1:4185',
      reuseExistingServer: false,
      timeout: 20_000,
    },
    {
      command: 'node e2e/fixture-server.mjs',
      url: 'http://127.0.0.1:4186/__fixture/status',
      reuseExistingServer: false,
      timeout: 20_000,
    },
    {
      command: 'npm run preview -- --config e2e/vite-impact-preview.config.js --host 127.0.0.1 --port 4187',
      url: 'http://127.0.0.1:4187/impact',
      reuseExistingServer: false,
      timeout: 20_000,
    },
    {
      command: 'npm start',
      url: 'http://127.0.0.1:3088/staff/sign-in',
      cwd: '../..',
      // Keep fixture rendering independent of ignored local database flags.
      env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '3088', ENABLE_LOCAL_STAFF_AUTH: 'false', ENABLE_LOCAL_INQUIRIES: 'false', GOOGLE_CLIENT_ID: '', FACEBOOK_APP_ID: '', FACEBOOK_APP_SECRET: '' },
      reuseExistingServer: false,
      timeout: 20_000,
    },
  ],
});
