/** Heights measured by radar go wrong between tall towers: needles of a thousand metres and pits as deep, a point or two wide. Takes them out and
 *  leaves real peaks alone. `h`: n × n heights, changed in place; `step`: metres between two of them. Gives how many were changed. */
export function despike(h: Float32Array, n: number, step: number): number {
  const R = 4;
  const at = (i: number, j: number): number => h[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  const round: number[] = [];
  /** what is usual round a point, and how much it varies there */
  const usual = (i: number, j: number): [number, number] => {
    round.length = 0;
    for (let b = -R; b <= R; b += 1) for (let a = -R; a <= R; a += 1) round.push(at(i + a, j + b));
    round.sort((a, b) => a - b);
    const q = (f: number): number => round[Math.floor(f * round.length)];
    return [q(0.5), q(0.75) - q(0.25)];
  };
  const wrong = new Set<number>();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const v = h[j * n + i];
      const jump = Math.max(Math.abs(v - at(i - 1, j)), Math.abs(v - at(i + 1, j)), Math.abs(v - at(i, j - 1)), Math.abs(v - at(i, j + 1)));
      if (jump < 1.5 * step || jump < 60) continue;
      const [m, wide] = usual(i, j);
      if (Math.abs(v - m) > 40 + 3 * wide) wrong.add(j * n + i);
    }
  if (!wrong.size) return 0;
  // and its foot
  const fixed = new Map<number, number>();
  for (const k of wrong) {
    const [i0, j0] = [k % n, Math.floor(k / n)];
    for (let j = Math.max(0, j0 - 3); j <= Math.min(n - 1, j0 + 3); j++)
      for (let i = Math.max(0, i0 - 3); i <= Math.min(n - 1, i0 + 3); i++) {
        const c = j * n + i;
        if (fixed.has(c)) continue;
        const [m, wide] = usual(i, j);
        fixed.set(c, Math.abs(h[c] - m) > 8 + 1.5 * wide ? m : h[c]);
      }
  }
  let changed = 0;
  for (const [k, v] of fixed) {
    if (h[k] !== v) changed++;
    h[k] = v;
  }
  return changed;
}

/** In the far north the heights have mountains that aren't there, standing in the water and leaning on the coast. Takes them out of the sea, and
 *  lowers the shore next to one. Real cliffs stay: their land reaches into the sea by a point or two at most. `sea`: 1 where the map has sea. */
export function calmSea(h: Float32Array, sea: Uint8Array, n: number, step: number): number {
  const near = (k: number): number[] => {
    const i = k % n;
    return [i ? k - 1 : -1, i < n - 1 ? k + 1 : -1, k - n, k + n < n * n ? k + n : -1].filter((v) => v >= 0);
  };
  const far = (k: number): boolean => {
    const [i, j] = [k % n, Math.floor(k / n)];
    for (let b = Math.max(0, j - 2); b <= Math.min(n - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(n - 1, i + 2); a++) if (!sea[b * n + a]) return false;
    return true;
  };
  const seen = new Uint8Array(n * n);
  let wrong = 0;
  let shore: number[] = [];
  for (let k = 0; k < n * n; k++) {
    if (!sea[k] || seen[k] || h[k] <= 25) continue;
    const heap = [k];
    seen[k] = 1;
    let out = false;
    const beside: number[] = [];
    for (let q = 0; q < heap.length; q++) {
      out ||= far(heap[q]);
      for (const o of near(heap[q])) {
        if (!sea[o]) beside.push(o);
        else if (!seen[o] && h[o] > 25) {
          seen[o] = 1;
          heap.push(o);
        }
      }
    }
    if (!out) continue;
    wrong += heap.length;
    shore.push(...beside);
  }
  for (let k = 0; k < n * n; k++) if (sea[k]) h[k] = Math.min(h[k], -3);
  for (let d = 1; shore.length && d * step < 700; d++) {
    const next: number[] = [];
    const most = 5 + 0.3 * d * step;
    for (const k of shore) {
      if (sea[k] || seen[k] || h[k] <= most) continue;
      seen[k] = 1;
      h[k] = most;
      wrong++;
      next.push(...near(k));
    }
    shore = next;
  }
  return wrong;
}
