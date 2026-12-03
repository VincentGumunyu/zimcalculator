import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./tests/setup.ts'],
    include: [
      'tests/unit/**/*.test.{ts,tsx}',
      'tests/integration/**/*.test.{ts,tsx}',
      'tests/security/**/*.test.{ts,tsx}',
    ],
    exclude: ['node_modules', '.next', 'tests/e2e/**'],
    // Worker threads rather than child processes: the fork pool has to spawn a
    // fresh `node` process per file, which is slow and can time out on locked
    // down or low-resource machines (the pilot runs on entry-level Android).
    pool: 'threads',
    restoreMocks: true,
    reporters: ['default'],
  },
});
