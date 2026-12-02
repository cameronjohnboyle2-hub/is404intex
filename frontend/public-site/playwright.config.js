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
    baseURL: 'http://127.0.0.1:4175',
    headless: true,
    launchOptions: { channel: 'chrome' },
    viewport: { width: 1440, height: 1000 },
    trace: 'off',
    video: 'off',
  },
  webServer: [
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 4175',
      url: 'http://127.0.0.1:4175',
      reuseExistingServer: false,
      timeout: 20_000,
    },
    {
      command: 'node e2e/fixture-server.mjs',
      url: 'http://127.0.0.1:4176/__fixture/status',
      reuseExistingServer: false,
      timeout: 20_000,
    },
    {
      command: 'npm start',
      url: 'http://127.0.0.1:3087/staff/sign-in',
      cwd: '../..',
      env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '3087' },
      reuseExistingServer: false,
      timeout: 20_000,
    },
  ],
});
