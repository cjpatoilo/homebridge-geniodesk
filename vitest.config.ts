import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/test-helpers.ts'],
      // Ratchet: raise towards 100% as coverage improves; never lower.
      thresholds: {
        statements: 95,
        branches: 87,
        functions: 93,
        lines: 96,
      },
    },
  },
});
