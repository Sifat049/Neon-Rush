import { rng } from '../game/core/math';
import type { RaceSummary } from '../game/core/race';

/** Three small goals per day, the same for everybody on that date. Rewards are paid automatically. */
export interface MissionState { day: string; prog: number[]; done: boolean[] }
interface MissionDef { id: string; text: (n: number) => string; targets: number[]; reward: number; gain: (s: RaceSummary) => number }

const finished = (s: RaceSummary) => (s.timedOut ? 0 : 1);
export const MISSIONS: MissionDef[] = [
  { id: 'coins', text: (n) => `Collect ${n} coins`, targets: [30, 45, 60], reward: 250, gain: (s) => s.coins },
  { id: 'near', text: (n) => `Get ${n} near misses`, targets: [4, 6, 8], reward: 300, gain: (s) => s.nearMisses },
  { id: 'drift', text: (n) => `Drift for ${n} seconds`, targets: [12, 18, 25], reward: 250, gain: (s) => s.driftTime },
  { id: 'grav', text: (n) => `Switch gravity ${n} times`, targets: [15, 25, 35], reward: 200, gain: (s) => s.gravSwitches },
  { id: 'jump', text: (n) => `Jump ${n} times`, targets: [8, 12, 16], reward: 200, gain: (s) => s.jumps },
  { id: 'bike', text: (n) => `Finish ${n} races on a bike`, targets: [1, 2, 3], reward: 350, gain: (s) => (s.bike ? finished(s) : 0) },
  { id: 'wheelie', text: (n) => `Hold wheelies for ${n} seconds`, targets: [6, 10, 15], reward: 300, gain: (s) => s.wheelieTime },
  { id: 'podium', text: (n) => `Finish in the top 2 of ${n} Quick Races`, targets: [1, 2], reward: 400, gain: (s) => (s.mode === 'quick' && s.playerPlace <= 2 ? finished(s) : 0) },
  { id: 'km', text: (n) => `Ride ${n} km`, targets: [10, 15, 20], reward: 250, gain: (s) => s.distance / 1000 },
  { id: 'event', text: (n) => `Play ${n} event rounds (Drift, Stunt, Police)`, targets: [1, 2], reward: 300, gain: (s) => (s.event ? 1 : 0) },
];

export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function missionsFor(day: string) {
  const r = rng([...day].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7));
  const pool = [...MISSIONS];
  return Array.from({ length: 3 }, () => {
    const m = pool.splice(Math.floor(r() * pool.length), 1)[0];
    const target = m.targets[Math.floor(r() * m.targets.length)];
    return { id: m.id, text: m.text(target), target, reward: m.reward, gain: m.gain };
  });
}
/** Today's state: a saved state from another day is replaced by a fresh one. */
export function currentMissions(st: MissionState | undefined, day = today()): MissionState {
  return st && st.day === day && st.prog.length === 3 ? st : { day, prog: [0, 0, 0], done: [false, false, false] };
}
export function applyRace(st: MissionState | undefined, sum: RaceSummary, day = today()) {
  const cur = currentMissions(st, day);
  const next: MissionState = { day, prog: [...cur.prog], done: [...cur.done] };
  const completed: { text: string; reward: number }[] = [];
  missionsFor(day).forEach((m, i) => {
    if (next.done[i]) return;
    next.prog[i] = Math.min(m.target, next.prog[i] + m.gain(sum));
    if (next.prog[i] >= m.target - 1e-6) { next.done[i] = true; completed.push({ text: m.text, reward: m.reward }); }
  });
  return { state: next, completed };
}
