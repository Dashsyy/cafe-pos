import { defineConfig, devices } from '@playwright/test';

// Browser tests run against the real app, on their own ports and a fresh
// in-memory database, so they never touch your local data or a running `npm run dev`.
export const E2E_OUTBOX = '.data/e2e-outbox.jsonl';

export default defineConfig({
  testDir: 'apps/web/e2e',
  use: { baseURL: 'http://localhost:5174', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run dev -w @cafe-pos/server',
      env: { PORT: '3001', PGLITE_DIR: 'memory', OUTBOX_FILE: `../../${E2E_OUTBOX}` },
      url: 'http://localhost:3001/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npm run dev -w @cafe-pos/web',
      env: { WEB_PORT: '5174', API_PORT: '3001' },
      url: 'http://localhost:5174',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
