import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 8,
  timeout: 90_000,
  expect: { timeout: 8_000 },
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, baseURL: 'http://localhost:5173' },
  webServer: [
    { command: 'npx vite', url: 'http://localhost:5173', reuseExistingServer: true },
    // The packaged app, for the offline test.
    { command: 'npx vite build && npx vite preview', url: 'http://localhost:4173', reuseExistingServer: false },
  ],
});
