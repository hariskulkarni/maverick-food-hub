import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // Some tests scan or import every route file, which passes 5 s on a busy machine.
    testTimeout: 20_000,
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', '__tests__/**/*.test.ts'],
    setupFiles: []
  },
  // tsconfig keeps jsx: "preserve" for Next; tests that render components need it compiled.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') }
  }
});
