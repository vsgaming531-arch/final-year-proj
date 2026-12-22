import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // `npm run perf` times the packaged code, but needs the /dev page to open a long list. Its files go to dist-perf.
  define: mode === 'perf' ? { 'import.meta.env.DEV': 'true' } : {},
  build: { outDir: mode === 'perf' ? 'dist-perf' : 'dist' },
  // The desktop shell's build files are locked while Rust compiles, so the watcher skips them.
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  preview: { port: 4173, strictPort: true },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], setupFiles: ['src/test/setup.ts'] },
}));
