import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts/,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4317',
    acceptDownloads: true,
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 900 }
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4317',
    url: 'http://127.0.0.1:4317/',
    reuseExistingServer: false,
    timeout: 180_000
  }
});
