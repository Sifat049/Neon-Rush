/* Headless tests for v2: bikes, wheelie, coins, near miss, slipstream, ghost, daily missions, frame pacing, touch input. */
const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };

import { Race } from '../src/game/core/race';
import { TRACKS } from '../src/game/tracks/definitions';
import { getTrack } from '../src/game/tracks/trackData';
import { CARS, effectiveStats, getCar, isBike, noUpgrades } from '../src/game/vehicles/cars';
import { emptyInput } from '../src/game/core/types';
import { createAI, updateAI } from '../src/game/ai/ai';
import { obstacleX, placeAt } from '../src/game/physics/racerPhysics';
import { buildCoins } from '../src/game/core/coins';
import { ghostAt, ghostTimeAt, GhostPose, loadGhost, saveGhost } from '../src/game/core/ghost';
import { applyRace, currentMissions, missionsFor } from '../src/store/missions';
import { computeRewards, loadSave } from '../src/store/saveData';
import { RefreshMeter, vsyncStep } from '../src/game/core/pacing';
import { rampSteer, tiltRoll } from '../src/controls/input';

const DT = 1 / 60;
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, info = '') => { (cond ? pass++ : fail++); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const mk = (mode: any, trackId: string, id = 'spark') => new Race({ mode, trackId, carId: id, paintIndex: 0, stats: effectiveStats(getCar(id), noUpgrades()) });
const go = (r: Race) => { for (let i = 0; i < 300 && r.phase === 'countdown'; i++) r.step(DT, emptyInput()); r.drainEvents(); };
const bot = (r: Race, max = 60 * 600, each?: () => void) => { r.player.ai = createAI({ skill: 0.95, speedScale: 1 }, 3); let n = 0; while (!r.over && n++ < max) { updateAI(r, r.player, DT); r.step(DT, r.player.input); each?.(); } return n; };

// ---------- wheelie
{
  const run = (id: string) => {
    const r = mk('free', 'neon-city', id); go(r); r.obstacles.length = 0;
    const inp = emptyInput(); inp.throttle = 1;
    for (let i = 0; i < 180; i++) r.step(DT, inp);
    r.player.boostEnergy = 10; r.drainEvents(); inp.drift = true;
    for (let i = 0; i < 120; i++) r.step(DT, inp);
    const lifted = r.player.wheelie, e = r.player.boostEnergy; inp.drift = false;
    for (let i = 0; i < 30; i++) r.step(DT, inp);
    return { lifted, gain: e - 10, ev: r.drainEvents().find((x) => x.type === 'wheelie'), t: r.player.wheelieT };
  };
  const b = run('bolt'), c = run('viper');
  ok('bike does a wheelie with DRIFT and no steering', b.lifted > 0.95 && Math.abs(b.t - 2) < 0.05, `time ${b.t.toFixed(2)}s`);
  ok('wheelie charges boost and reports its length', b.gain > 20 && !!b.ev, `+${b.gain.toFixed(1)}`);
  ok('a car never does a wheelie', c.lifted === 0 && c.t === 0 && !c.ev, `+${c.gain.toFixed(1)}`);
}
// ---------- every bike on every track, rivals on bikes too
for (const t of TRACKS) for (const c of CARS.filter((x) => x.kind === 'bike')) {
  const r = mk('quick', t.id, c.id);
  const allBikes = r.racers.every((x) => x.bike && isBike(x.carId));
  bot(r);
  const ai = r.racers.filter((x) => !x.isPlayer);
  ok(`${t.name} / ${c.name}: bike race finishes, nobody gets stuck`, allBikes && r.over && r.player.finished && ai.every((a) => a.falls <= 2 && a.dist > r.track.length * t.laps * 0.7),
    `P${r.summary!.playerPlace} ${r.summary!.totalTime.toFixed(1)}s, coins ${r.summary!.coins}, near ${r.summary!.nearMisses}, hits ${r.player.hits}`);
}
ok('cars still race cars', mk('quick', 'neon-city', 'viper').racers.every((x) => !x.bike));
// ---------- places: same answer as sorting
{
  const r = mk('quick', 'neon-city', 'viper'); let bad = 0;
  bot(r, 60 * 400, () => {
    const s = [...r.racers].sort((a, b) => (a.finished && b.finished ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.dist - a.dist));
    s.forEach((x, i) => { if (x.place !== i + 1) bad++; });
  });
  ok('positions match a plain sort in every step of a race', bad === 0, `${bad} differences`);
}
// ---------- coins
for (const t of TRACKS) {
  const tr = getTrack(t.id), coins = buildCoins(tr, tr.obstacles);
  const inGap = coins.filter((c) => tr.gapMask(c.s) & (1 << c.surface)).length;
  const inObs = coins.filter((c) => tr.obstacles.some((o) => o.surface === c.surface && Math.abs(o.s - c.s) < o.hl + 0.6 && Math.abs(o.x - c.x) < o.hw + 0.6)).length;
  ok(`${t.name}: coins are reachable`, coins.length > 30 && !inGap && !inObs && coins.every((c) => Math.abs(c.x) < tr.W - 1.7), `${coins.length} coins, ${inGap} in gaps, ${inObs} in obstacles`);
}
{
  const r = mk('free', 'neon-city'); go(r); r.obstacles.length = 0;
  const i0 = r.coins.findIndex((c, i) => c.surface === 0 && [1, 2, 3, 4, 5].every((k) => { const q = r.coins[i + k]; return q?.surface === 0 && Math.abs(q.x - c.x) < 0.01 && q.s - c.s < 40; }));
  const c0 = r.coins[i0];
  placeAt(r, r.player, c0.s - 15, c0.x, 0); r.player.lapIdx = 0; r.player.speed = 70;
  for (let i = 0; i < 60; i++) { r.player.x = c0.x; r.player.vx = 0; r.step(DT, emptyInput()); }
  ok('riding through a line collects all 6 coins at 250 km/h', r.coinCount === 6, `${r.coinCount}`);
  placeAt(r, r.player, c0.s - 15, c0.x, 0); r.player.speed = 70;
  for (let i = 0; i < 60; i++) { r.player.x = c0.x; r.player.vx = 0; r.step(DT, emptyInput()); }
  ok('the same coins cannot be taken twice in a lap', r.coinCount === 6);
  placeAt(r, r.player, r.track.length + c0.s - 15, c0.x, 0); r.player.speed = 70;
  for (let i = 0; i < 60; i++) { r.player.x = c0.x; r.player.vx = 0; r.step(DT, emptyInput()); }
  ok('coins are back in the next lap', r.coinCount === 12, `${r.coinCount}`);
}
// ---------- near miss
{
  const test = (gap: number, speed: number) => {
    const r = mk('free', 'gravity-core'); go(r);
    const o = r.obstacles.find((q) => q.kind === 'block' && Math.abs(q.x) < 4 && r.obstacles.every((z) => z === q || z.surface !== q.surface || Math.abs(z.s - q.s) > 26))!;
    const side = o.x > 0 ? -1 : 1, x = obstacleX(o, 0) + side * (o.hw + r.player.halfW + gap);
    placeAt(r, r.player, o.s - 20, x, o.surface * Math.PI / 2); r.player.speed = speed; r.player.boostEnergy = 0;
    for (let i = 0; i < 60; i++) { r.player.x = x; r.player.vx = 0; r.step(DT, emptyInput()); }
    return { n: r.nearMisses, hits: r.player.hits };
  };
  const a = test(0.5, 70), b = test(3, 70), c = test(0.5, 30), d = test(-0.4, 70);
  ok('close pass at speed = near miss', a.n === 1 && a.hits === 0);
  ok('wide pass, slow pass and a crash are not near misses', b.n === 0 && c.n === 0 && d.n === 0 && d.hits === 1, JSON.stringify({ b, c, d }));
}
// ---------- slipstream
{
  const r = mk('quick', 'neon-city', 'bolt'); go(r); r.obstacles.length = 0;
  const p = r.player, o = r.racers[1];
  placeAt(r, p, 300, 0, 0); placeAt(r, o, 312, 0, 0); p.speed = 60; const inp = emptyInput(); inp.throttle = 0.9;
  let seen = false;
  for (let i = 0; i < 60; i++) { o.dist = p.dist + 12; o.s = p.s + 12; o.x = p.x; o.theta = o.thetaTarget = 0; o.speed = p.speed; r.step(DT, inp); seen ||= r.drainEvents().some((e) => e.type === 'slip'); }
  ok('sitting behind a rival builds slipstream', p.slip > 0.95 && seen);
  placeAt(r, o, 1500, 0, 0); for (let i = 0; i < 60; i++) r.step(DT, inp);
  ok('slipstream fades when the rival is gone', p.slip === 0);
}
// ---------- ghost
{
  const r = mk('trial', 'neon-city', 'bolt'); const truth: { t: number; pos: number[] }[] = [];
  bot(r, 60 * 400, () => { if (r.phase === 'racing') truth.push({ t: r.time, pos: [r.player.dist, r.player.x] }); });
  const g = { v: 1 as const, L: r.track.length, time: r.summary!.totalTime, carId: 'bolt', paint: 0, d: r.ghostRec };
  saveGhost('neon-city', g);
  const back = loadGhost('neon-city', r.track.length)!;
  const out: GhostPose = { dist: 0, x: 0, theta: 0, h: 0 };
  let err = 0, n = 0;
  for (const q of truth) if (ghostAt(back, q.t, out)) { err = Math.max(err, Math.abs(out.dist - q.pos[0]) , Math.abs(out.x - q.pos[1])); n++; }
  ok('ghost replays the recorded run', n > truth.length * 0.98 && err < 3, `max error ${err.toFixed(2)} m over ${n} frames, ${(mem.get('neonrush.ghost.neon-city')!.length / 1024).toFixed(0)} KB saved`);
  const mid = truth[Math.floor(truth.length / 2)];
  ok('ghost time gap is right', Math.abs(ghostTimeAt(back, mid.pos[0])! - mid.t) < 0.11);
  ok('a ghost of an edited (other length) track is ignored', loadGhost('neon-city', r.track.length + 40) === null);
  const r2 = mk('trial', 'neon-city', 'raptor'); r2.ghost = back; bot(r2);
  ok('beating the ghost is detected', r2.summary!.ghostBeaten === (r2.summary!.totalTime < back.time), `ghost ${back.time.toFixed(1)}s, run ${r2.summary!.totalTime.toFixed(1)}s`);
}
// ---------- daily missions
{
  const days = Array.from({ length: 400 }, (_, i) => new Date(2026, 0, 1 + i)).map((d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
  ok('3 different missions every day', days.every((d) => new Set(missionsFor(d).map((m) => m.id)).size === 3));
  ok('missions are the same for the whole day', JSON.stringify(missionsFor('2026-12-25')) === JSON.stringify(missionsFor('2026-12-25')));
  const sum = { mode: 'quick', playerPlace: 1, coins: 99, nearMisses: 99, driftTime: 99, gravSwitches: 99, jumps: 99, bike: true, wheelieTime: 99, distance: 99000, event: undefined } as any;
  let st = currentMissions(undefined, '2026-12-25'), paid = 0;
  for (let i = 0; i < 5; i++) { const a = applyRace(st, { ...sum, event: {} }, '2026-12-25'); st = a.state; paid += a.completed.length; }
  ok('each mission is paid exactly once', paid === 3 && st.done.every(Boolean));
  ok('a new day starts fresh', currentMissions(st, '2026-12-26').done.every((x) => !x));
}
// ---------- rewards + old saves
{
  const r = mk('quick', 'neon-city'); bot(r);
  const w = computeRewards(r.summary!), c = w.lines.find(([k]) => k.startsWith('Coins'));
  ok('coins pay 3 credits each', r.summary!.coins === 0 ? !c : c?.[1] === r.summary!.coins * 3);
  ok('reward total equals its lines', w.lines.reduce((a, [, v]) => a + v, 0) === w.credits);
  mem.set('neonrush.save.v1', JSON.stringify({ version: 1, name: 'OLD', credits: 5000, unlockedCars: ['viper', 'nova'], selectedCar: 'nova', stats: { races: 7 }, settings: { quality: 'LOW', autoPerf: true, fps: 60 } }));
  const s = loadSave();
  ok('an old save keeps its progress and gets the free bike', s.credits === 5000 && s.stats.races === 7 && s.unlockedCars.join() === 'viper,spark,nova' && s.selectedCar === 'nova' && s.stats.coins === 0 && s.settings.steerMode === 'buttons' && !!s.upgrades.raptor);
}
// ---------- frame pacing
{
  const t: [number, number, number][] = [[60, 60, 1], [59.9, 60, 1], [90, 60, 1], [120, 60, 2], [144, 60, 2], [60, 30, 2], [90, 30, 3], [120, 30, 4], [120, 0, 1], [48, 60, 1]];
  ok('fps cap is always a whole number of screen refreshes', t.every(([hz, cap, n]) => vsyncStep(hz, cap) === n), t.map(([h, c, n]) => `${h}Hz/${c}=${vsyncStep(h, c)}${vsyncStep(h, c) === n ? '' : '!'}`).join(' '));
  const m = new RefreshMeter(); let now = 0;
  for (let i = 0; i < 200; i++) { now += i % 9 === 0 ? 33.3 : 11.11; m.push(now); }
  ok('refresh rate is measured despite slow frames', Math.abs(m.hz - 90) < 1, m.hz.toFixed(1));
}
// ---------- input helpers
{
  let s = 0, frames = 0; while (s < 1 && frames < 100) { s = rampSteer(s, 1, DT); frames++; }
  ok('button steering reaches full lock in about 1/8 s', frames >= 6 && frames <= 9, `${frames} frames`);
  let z = 1, f2 = 0; while (z !== 0 && f2 < 100) { z = rampSteer(z, 0, DT); f2++; }
  ok('and lets go faster', f2 < frames, `${f2} frames`);
  const g = 9.8, a = (20 * Math.PI) / 180;
  ok('tilt works in both landscape directions', Math.abs(tiltRoll(g * Math.cos(a), g * Math.sin(a), 90) - a) < 1e-6 && Math.abs(tiltRoll(-g * Math.cos(a), -g * Math.sin(a), 270) - a) < 1e-6 && Math.abs(tiltRoll(g, 0, 90)) < 1e-9);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
