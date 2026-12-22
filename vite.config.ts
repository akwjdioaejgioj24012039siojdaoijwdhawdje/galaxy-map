import { binJson } from './scripts/bin_json.mjs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [binJson()],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
