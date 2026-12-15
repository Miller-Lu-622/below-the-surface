import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'services/*/test/**/*.test.ts'],
    globalSetup: ['./scripts/test-mongo.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
