import { binJson } from './scripts/bin_json.mjs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [binJson()],
  build: { assetsInlineLimit: 0 }, // real files, never data: addresses
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
