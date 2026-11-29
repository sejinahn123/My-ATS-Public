import { defineConfig } from 'vitest/config';
import { loadLocalEnv } from '../../scripts/load-local-env.mjs';

// The existing suite includes PostgreSQL integration cases using isolated schemas.
loadLocalEnv();

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
