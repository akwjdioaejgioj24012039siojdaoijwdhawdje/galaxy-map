import { describe, expect, it } from 'vitest';

/** Regression guard: smoothstep with edge0 > edge1 is undefined in GLSL (NaN on ANGLE/Metal/mobile). */
describe('shader sources', () => {
  const sources = import.meta.glob<string>(['./*.ts', '!./*.test.ts'], { query: '?raw', import: 'default', eager: true });
  const files = Object.keys(sources);
  it('scans the shader files', () => expect(files.length).toBeGreaterThan(4));
  const read = (f: string): string => sources[f];
  const num = '(-?\\d+(?:\\.\\d*)?|-?\\.\\d+)';
  const re = new RegExp(`smoothstep\\(\\s*${num}\\s*,\\s*${num}\\s*,`, 'g');

  it('has no smoothstep with literal edge0 > edge1', () => {
    const bad: string[] = [];
    for (const f of files) {
      const src = read(f);
      for (const m of src.matchAll(re)) if (parseFloat(m[1]) > parseFloat(m[2])) bad.push(`${f}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });
  it('has no pow() with a literal-squared base that could be negative', () => {
    const bad: string[] = [];
    for (const f of files) {
      const src = read(f);
      for (const m of src.matchAll(/pow\([^;]*?,\s*2\.0\)/g)) bad.push(`${f}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });
});
