import { angDiff, lerp } from './math';

/** A recorded time-trial run: flat [distance, x, theta, height] samples, one every GHOST_DT seconds. */
export interface GhostData { v: 1; L: number; time: number; carId: string; paint: number; d: number[] }
export const GHOST_DT = 0.1;
const KEY = (trackId: string) => `neonrush.ghost.${trackId}`;

export function loadGhost(trackId: string, length: number): GhostData | null {
  try {
    const g = JSON.parse(localStorage.getItem(KEY(trackId)) ?? 'null') as GhostData | null;
    // a custom track that was edited has a different length: its old ghost no longer fits
    if (!g || g.v !== 1 || !Array.isArray(g.d) || g.d.length < 8 || Math.abs(g.L - length) > 0.5) return null;
    return g;
  } catch { return null; }
}
export function saveGhost(trackId: string, g: GhostData) {
  try { localStorage.setItem(KEY(trackId), JSON.stringify(g)); } catch { /* storage full: play on without a ghost */ }
}

export interface GhostPose { dist: number; x: number; theta: number; h: number }
/** Pose at time t. Returns false when the recording has ended. */
export function ghostAt(g: GhostData, t: number, out: GhostPose): boolean {
  const n = g.d.length / 4, f = Math.max(0, t / GHOST_DT), i = Math.floor(f);
  if (i >= n - 1) return false;
  const a = i * 4, b = a + 4, k = f - i, d = g.d;
  const jump = d[b] < d[a] - 5; // respawn: do not slide backwards along the track
  out.dist = jump ? d[a] : lerp(d[a], d[b], k);
  out.x = jump ? d[a + 1] : lerp(d[a + 1], d[b + 1], k);
  out.theta = d[a + 2] + angDiff(d[a + 2], d[b + 2]) * k;
  out.h = jump ? d[a + 3] : lerp(d[a + 3], d[b + 3], k);
  return true;
}
/** When did the ghost first reach this distance? */
export function ghostTimeAt(g: GhostData, dist: number): number | null {
  const n = g.d.length / 4;
  if (dist <= g.d[0]) return 0;
  if (dist > g.d[(n - 1) * 4]) return null;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g.d[m * 4] < dist) lo = m; else hi = m; }
  const a = g.d[lo * 4], b = g.d[hi * 4];
  return (lo + (b > a ? (dist - a) / (b - a) : 0)) * GHOST_DT;
}
