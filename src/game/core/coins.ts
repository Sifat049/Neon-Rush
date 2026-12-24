import { rng, TAU } from './math';
import type { Obstacle } from './types';
import type { TrackData } from '../tracks/trackData';

export interface Coin { s: number; surface: number; x: number }
export const COIN_VALUE = 3; // credits per coin

/** Lines and waves of coins, the same every time for a track. Never inside a gap or an obstacle. */
export function buildCoins(tr: TrackData, obstacles: Obstacle[]): Coin[] {
  const r = rng(tr.def.seed + 4242);
  const L = tr.length, lim = tr.W - 3;
  const coins: Coin[] = [];
  const N = 6, gap = 7;
  for (let s = 130; s < L - 90; s += 130 + r() * 90) {
    const q = r();
    const surface = q < 0.46 ? 0 : q < 0.66 ? 1 : q < 0.8 ? 2 : 3;
    const x0 = (r() * 2 - 1) * (lim - 1.5), wave = r() < 0.45 ? 1.4 + r() * 1.2 : 0, dir = r() < 0.5 ? -1 : 1;
    for (let i = 0; i < N; i++) {
      const cs = s + i * gap;
      const x = Math.max(-lim, Math.min(lim, x0 + dir * wave * Math.sin((i / (N - 1)) * TAU * 0.5) * 1.6));
      if (cs > L - 40 || tr.gapMask(cs) & (1 << surface) || tr.gapMask(cs + 8) & (1 << surface) || tr.gapMask(cs - 8) & (1 << surface)) continue;
      if (obstacles.some((o) => o.surface === surface && Math.abs(o.s - cs) < 9 && Math.abs(o.x - x) < o.hw + o.amp + 1.6)) continue;
      coins.push({ s: cs, surface, x });
    }
  }
  return coins;
}
