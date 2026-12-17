import { defineConfig, devices } from '@playwright/test';

// Browser tests run against the real app: the server and the web page together.
export default defineConfig({
  testDir: 'apps/web/e2e',
  use: { baseURL: 'http://localhost:5173', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Start the server and the web page, and wait until both answer.
  webServer: [
    {
      command: 'npm run dev -w @cafe-pos/server',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npm run dev -w @cafe-pos/web',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
