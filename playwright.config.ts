import { defineConfig, devices } from '@playwright/test';

// Browser tests run against the real app, on its own port and a fresh
// in-memory database, so they never touch your local data or a running `npm run dev`.
export const E2E_OUTBOX = '.data/e2e-outbox.jsonl';

export default defineConfig({
  testDir: 'apps/web/e2e',
  use: { baseURL: 'http://localhost:3001', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The built app, served by the server, as in a real shop. Only the built app works offline (NFR-04).
  webServer: {
    command: 'npm run build && npm start',
    env: { PORT: '3001', PGLITE_DIR: 'memory', OUTBOX_FILE: `../../${E2E_OUTBOX}` },
    url: 'http://localhost:3001/api/health',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
