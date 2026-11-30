import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Nest relies on emitted design:paramtypes for DI and DTO validation;
  // esbuild drops them, so tests use the same decorator metadata as tsc.
  plugins: [
    swc.vite({
      jsc: {
        target: 'es2022',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
        keepClassNames: true,
      },
    }),
  ],
  test: {
    setupFiles: ['./src/test/setup-env.ts'],
    testTimeout: 45_000,
    hookTimeout: 45_000,
    // Integration tests share Postgres and Redis; run files serially.
    fileParallelism: false,
  },
});
