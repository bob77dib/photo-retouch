import { defineConfig } from '@playwright/test';

// Runs against the real production build, not the dev server.
export default defineConfig({
  testDir: 'tests/e2e-pwa',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4199',
    viewport: { width: 420, height: 860 },
    launchOptions: { executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] },
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4199 --strictPort',
    url: `http://localhost:4199${process.env.BASE_PATH || '/'}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
