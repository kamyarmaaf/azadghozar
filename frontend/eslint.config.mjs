import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';

export default defineConfig([
  ...nextVitals,
  globalIgnores([
    // Next builds and browser-audit output; source, scripts and tests stay linted.
    '.next*/**',
    'out/**',
    'artifacts/**',
    'node_modules/**',
    'next-env.d.ts',
    '**/*.d.mts',
  ]),
]);
