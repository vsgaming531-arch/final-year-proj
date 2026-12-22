import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** Timing needs the computer to itself, so this runs apart from the other browser tests: `npm run perf`. */
export default defineConfig({
  ...base,
  testMatch: 'performance.ts',
  workers: 1,
  use: { ...base.use, baseURL: 'http://localhost:4174' },
  webServer: { command: 'npx vite build --mode perf && npx vite preview --mode perf --port 4174', url: 'http://localhost:4174', reuseExistingServer: false },
});
