import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  // Next compiles JSX with the automatic runtime; tests must do the same (no `import React` in components).
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': r('./src'),
      // `server-only` throws outside a React Server environment; unit tests run in plain Node.
      'server-only': r('./tests/stubs/server-only.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tests/unit/**/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    coverage: {
      provider: 'v8',
      include: ['src/platform/**/*.ts', 'src/shared/contracts/**/*.ts', 'src/shared/i18n/**/*.ts'],
      // Thin wiring over live Supabase/Next (covered by pgTAP + Playwright, not unit tests) is excluded so the
      // threshold measures logic. Thresholds are conservative until the first real coverage run sets a baseline.
      exclude: [
        '**/*.test.ts',
        '**/index.ts',
        '**/server.ts',
        '**/server-client.ts',
        '**/service-client.ts',
        '**/browser-client.ts',
        '**/update-session.ts',
        '**/authz-db.ts',
        '**/supabase/ops.ts',
        '**/testing/**',
      ],
      thresholds: { lines: 70, functions: 70, branches: 60, statements: 70 },
    },
  },
});
