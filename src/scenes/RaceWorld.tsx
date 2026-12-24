import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { QualityCfg } from '../game/core/quality';
import { getRace } from '../game/core/session';
import { Race } from '../game/core/race';
import { createTrackVisuals } from '../game/tracks/trackVisuals';
import { funnyAlways } from '../game/funny';
import { funny } from '../game/funny';
import { buildCar, CarModel } from '../game/vehicles/carModel';
import { getCar } from '../game/vehicles/cars';
import { Particles, ParticleApi } from '../game/effects/Particles';
import { SpeedLines } from '../game/effects/SpeedLines';
import { Rain } from '../game/effects/Rain';
import { WEATHERS } from '../game/weather/weather';
import { clamp, damp } from '../game/core/math';
import { clearPulses, readInput } from '../controls/input';
import { useGame } from '../store/gameStore';
import { hudMessage, useHud } from '../store/hudStore';
import { audio } from '../game/audio/audio';
import type { RaceEvent } from '../game/core/types';
import { formatTime } from '../game/core/math';
import { EventLayer } from './EventLayer';
import { CoinLayer } from './CoinLayer';
import { GhostLayer } from './GhostLayer';
import { buzz } from '../game/haptics';

const DT = 1 / 60;
const isTouch = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);
const frameInfo = { speedF: 0, boost: false, alpha: 1 };
const SPARK_HIT = new THREE.Color(1, 0.6, 0.2), SPARK_SCRAPE = new THREE.Color(1, 0.8, 0.3), SPARK_COIN = new THREE.Color(1, 0.85, 0.3);

export function RaceWorld({ cfg }: { cfg: QualityCfg }) {
  const race = getRace() as Race;
  const scene = useThree((s) => s.scene);
  const particles = useRef<ParticleApi>(null);
  const vis = useMemo(() => createTrackVisuals(race.track, cfg, race.obstacles, race.gates), [race, cfg]);
  const models = useMemo<CarModel[]>(() => race.racers.map((r) => buildCar(getCar(r.carId).design, r.primary, r.accent)), [race]);
  useEffect(() => { vis.setWeather(race.weather); }, [vis, race]);
  useEffect(() => () => vis.dispose(), [vis]);
  useEffect(() => () => models.forEach((m) => m.dispose()), [models]);
  useEffect(() => {
    const pal = race.track.def.palette;
    const w = WEATHERS[race.weather];
    scene.fog = new THREE.Fog(w.fogColor ?? pal.fog, 80 * w.fogNearMul, 1200 * w.fogFarMul);
    return () => { scene.fog = null; };
  }, [scene, race]);

  return (
    <>
      <primitive object={vis.group} />
      {models.map((m, i) => <primitive key={i} object={m.group} />)}
      <ambientLight intensity={0.9 * WEATHERS[race.weather].light * (race.track.def.lighting ?? 1)} color="#9fb4ff" />
      <directionalLight position={[40, 80, 30]} intensity={1.4 * WEATHERS[race.weather].light * (race.track.def.lighting ?? 1)} color={race.weather === 'sunset' ? '#ff9a5a' : '#ffffff'} />
      <hemisphereLight args={['#6fa8ff', '#2a0a40', 0.8 * WEATHERS[race.weather].light]} />
      {WEATHERS[race.weather].rain > 0 && <Rain count={cfg.speedLines * 6} intensity={WEATHERS[race.weather].rain} getSpeed={() => frameInfo.speedF * 60} />}
      {WEATHERS[race.weather].dust > 0 && <Rain dust count={cfg.speedLines * 5} intensity={WEATHERS[race.weather].dust} getSpeed={() => frameInfo.speedF * 60} />}
      {WEATHERS[race.weather].headlights > 0.3 && cfg.post && <Headlights model={models[0]} intensity={WEATHERS[race.weather].headlights} />}
      {race.event && <EventLayer race={race} />}
      {race.coins.length > 0 && <CoinLayer race={race} />}
      {race.ghost && <GhostLayer race={race} ghost={race.ghost} alpha={() => frameInfo.alpha} />}
      <Particles ref={particles} max={cfg.particles} />
      <SpeedLines count={cfg.speedLines} getSpeed={() => ({ f: frameInfo.speedF, boost: frameInfo.boost })} />
      <RaceRunner race={race} models={models} particles={particles} vis={vis} />
    </>
  );
}

const _v = new THREE.Vector3(), _fwd = new THREE.Vector3(), _up = new THREE.Vector3(), _q = new THREE.Quaternion(), _look = new THREE.Vector3(), _desired = new THREE.Vector3(), _p = new THREE.Vector3(), _off = new THREE.Vector3();

function RaceRunner({ race, models, particles, vis }: { race: Race; models: CarModel[]; particles: React.RefObject<ParticleApi>; vis: ReturnType<typeof createTrackVisuals> }) {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), camObj = useThree((s) => s.camera);
  const cam = useRef({ pos: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: 70, shake: 0, kick: 0, init: false, roll: 0, h: 0 });
  // smoothed looks of every vehicle, updated each drawn frame (the physics only ticks 60x per second)
  const looks = useRef(race.racers.map(() => ({ yaw: 0, roll: 0, pitch: 0, steer: 0, wheelie: 0 })));
  const acc = useRef(0);
  const hudT = useRef(0);
  const fpsRef = useRef({ n: 0, t: 0, v: 60 });
  const pend = useRef({ gl: false, gr: false });
  const finished = useRef(false);
  const lastPaused = useRef(false);
  const lastPhase = useRef('');
  const palette = race.track.def.palette;
  const accent = useMemo(() => new THREE.Color(palette.a), [palette]);
  const motes = useMemo(() => [accent, new THREE.Color(palette.b)], [accent, palette]);

  // compile every shader during the countdown, not in the middle of the race (that causes a freeze on phones)
  useEffect(() => { const id = requestAnimationFrame(() => gl.compile(scene, camObj)); return () => cancelAnimationFrame(id); }, [gl, scene, camObj, race]);

  useEffect(() => {
    audio.engineStart();
    audio.music('race');
    race.refreshPoses();
    useHud.setState({ msg: null, count: '', coins: 0, ghost: null, slip: false, wheelie: 0, lastLap: null }); // nothing left over from the last race
    return () => { audio.engineStop(); audio.music('menu'); };
  }, [race]);

  const emitSparks = (pos: THREE.Vector3, normal: THREE.Vector3, n: number, power: number, col: THREE.Color) => {
    const pa = particles.current; if (!pa) return;
    for (let i = 0; i < n; i++) {
      _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(power * (0.3 + Math.random()));
      _v.addScaledVector(normal, power * 0.4);
      pa.emit(pos.x, pos.y, pos.z, _v.x, _v.y, _v.z, col.r * 2, col.g * 1.4, col.b * 0.8, 0.7 + Math.random() * 0.6, 0.35 + Math.random() * 0.4);
    }
  };

  const handleEvents = (events: RaceEvent[]) => {
    const p = race.player;
    const shakeOn = useGame.getState().save.settings.shake;
    for (const e of events) {
      switch (e.type) {
        case 'count': audio.play('beep', 1, 1); useHud.setState({ count: String(e.n) }); break;
        case 'go': audio.play('go', 1, 1); useHud.setState({ count: 'GO!' }); window.setTimeout(() => useHud.setState({ count: '' }), 900); break;
        case 'hit': if (e.racer === 0) {
          audio.play('crash', 1, 0.9 + Math.random() * 0.2); if (shakeOn) cam.current.shake = Math.max(cam.current.shake, 0.9 * e.intensity);
          useHud.setState((s) => ({ flashHit: s.flashHit + 1 })); emitSparks(p.pos, p.normal, 26, 22, SPARK_HIT); buzz(90);
          { const f = funny('hit', race.time, 5, 0.8); if (f) hudMessage(f, 'bad'); }
        } break;
        case 'scrape': if (e.racer === 0) { audio.play('scrape', 0.7, 1, 0.1); if (shakeOn) cam.current.shake = Math.max(cam.current.shake, 0.18); _p.copy(p.pos).addScaledVector(p.lat, Math.sign(p.x) * 1.1); emitSparks(_p, p.normal, 4, 10, SPARK_SCRAPE); } break;
        case 'bump': { const f = e.racer === 0 ? funny('bump', race.time, 8, 0.5) : null; if (f) hudMessage(f, 'info'); } audio.play('land', 0.5, 1.4, 0.1); if (shakeOn) cam.current.shake = Math.max(cam.current.shake, 0.2); break;
        case 'jump': if (e.racer === 0) { { const f = funny('jump', race.time, 15, 0.2); if (f) hudMessage(f, 'info'); } audio.play('jump', 0.7); cam.current.kick = 6; } break;
        case 'land': if (e.racer === 0) { audio.play('land', 0.4 + e.intensity * 0.6); if (shakeOn) cam.current.shake = Math.max(cam.current.shake, 0.25 * e.intensity); cam.current.kick = -4; } break;
        case 'gravity': if (e.racer === 0) { audio.play('gravity', 0.9); useHud.setState((s) => ({ flashGrav: s.flashGrav + 1 })); } break;
        case 'boostStart': if (e.racer === 0) { buzz(25); { const f = funny('boost', race.time, 12, 0.35); if (f) hudMessage(f, 'good'); } audio.play('boost', 0.8); useHud.setState((s) => ({ flashBoost: s.flashBoost + 1 })); } break;
        case 'pad': if (e.racer === 0) { audio.play('pad', 0.8); if (e.kind === 'boost') useHud.setState((s) => ({ flashBoost: s.flashBoost + 1 })); } break;
        case 'checkpoint': if (e.racer === 0) { audio.play('checkpoint', 0.7); hudMessage(`CHECKPOINT  ${formatTime(race.time)}`, 'good'); } break;
        case 'lap': if (e.racer === 0) {
          useHud.setState({ lastLap: e.time, bestLap: isFinite(p.bestLap) ? p.bestLap : null });
          hudMessage(e.lap < race.laps ? `LAP ${e.lap} · ${formatTime(e.time)}${e.best ? '  BEST!' : ''}` : `FINAL LAP DONE · ${formatTime(e.time)}`, 'good');
          if (e.lap === race.laps - 1) window.setTimeout(() => hudMessage('FINAL LAP', 'info'), 1700);
        } break;
        case 'finish': if (e.racer === 0) { audio.play('victory', 1); hudMessage(race.event ? race.event.endText() : race.mode === 'challenge' ? 'COURSE COMPLETE' : `FINISHED — P${e.place}  ${e.place === 1 ? funnyAlways('win') : funnyAlways('lose')}`, 'good'); } break;
        case 'ev': if (e.sfx) audio.play(e.sfx as 'gateOk', 0.8); hudMessage(e.text, e.kind); break;
        case 'coin': audio.play('coin', 0.55, 1 + Math.min(0.5, (race.coinCount % 6) * 0.08), 0.02); emitSparks(p.pos, p.normal, 5, 7, SPARK_COIN); break;
        case 'near': audio.play('near', 0.8, 1, 0.1); buzz(20); hudMessage(e.combo > 1 ? `NEAR MISS x${e.combo}` : 'NEAR MISS! +BOOST', 'good'); break;
        case 'slip': audio.play('near', 0.4, 0.7, 0.4); break;
        case 'wheelie': if (e.racer === 0) hudMessage(`WHEELIE ${e.time.toFixed(1)} S`, 'good'); break;
        case 'fall': if (e.racer === 0) { buzz([60, 40, 120]); audio.play('fall', 0.8); hudMessage(funny('fall', race.time, 3, 1) ?? 'YOU FELL — RESPAWNING', 'bad'); } break;
        case 'respawn': if (e.racer === 0) cam.current.init = false; break;
        case 'gate': audio.play(e.ok ? 'gateOk' : 'gateBad', 0.8); hudMessage(e.ok ? `PERFECT ${Math.round(e.precision * 100)}%` : (funny('miss', race.time, 4, 0.8) ?? 'GATE MISSED'), e.ok ? 'good' : 'bad'); break;
      }
    }
  };

  useFrame((state, delta) => {
    const g = useGame.getState();
    const paused = g.paused;
    const camera = state.camera as THREE.PerspectiveCamera;
    const dt = Math.min(delta, 0.1);

    // ---------- fixed-timestep simulation
    if (!paused && !race.over) {
      acc.current += dt;
      const inp = readInput(dt);
      pend.current.gl ||= inp.gravLeft; pend.current.gr ||= inp.gravRight;
      let n = 0;
      while (acc.current >= DT && n < 6) {
        inp.gravLeft = pend.current.gl; inp.gravRight = pend.current.gr;
        pend.current.gl = pend.current.gr = false;
        race.step(DT, inp);
        acc.current -= DT; n++;
        handleEvents(race.drainEvents());
      }
      if (n === 6) acc.current = 0;
    } else if (paused) clearPulses();
    if (race.over && !finished.current && race.summary) { finished.current = true; g.finishRace(race.summary); }
    const alpha = paused || race.over ? 1 : acc.current / DT;
    frameInfo.alpha = alpha;

    // pause <-> audio
    if (paused !== lastPaused.current) { lastPaused.current = paused; if (paused) audio.engineStop(); else audio.engineStart(); }

    // ---------- interpolate cars
    const p = race.player;
    race.racers.forEach((r, i) => {
      const m = models[i];
      m.group.position.lerpVectors(r.prevPos, r.pos, alpha);
      m.group.quaternion.slerpQuaternions(r.prevQuat, r.quat, alpha);
      const t = state.clock.elapsedTime;
      const bob = r.grounded ? Math.sin(t * 6 + i * 2) * 0.03 : 0;
      const lk = looks.current[i];
      const fr = r.vx / 20; // about -1..1
      lk.steer = damp(lk.steer, r.input.steer, 12, dt);
      lk.yaw = damp(lk.yaw, -r.vx * 0.012 - (r.drifting ? r.input.steer * 0.35 : 0), 11, dt);
      lk.pitch = damp(lk.pitch, r.grounded ? 0 : clamp(r.vh * 0.012, -0.25, 0.25), 9, dt);
      if (r.bike) {
        // bikes lean into the corner; the front wheel comes up in a wheelie and a little under boost
        lk.roll = damp(lk.roll, clamp(-fr * 0.62 - lk.steer * 0.14 - (r.drifting ? r.input.steer * 0.22 : 0), -0.9, 0.9), 8, dt);
        lk.wheelie = damp(lk.wheelie, Math.max(r.wheelie * 0.62, r.boosting && r.grounded ? 0.1 : 0), 7, dt);
      } else lk.roll = damp(lk.roll, -clamp(r.vx * 0.022, -0.4, 0.4), 10, dt);
      m.pivot.position.y = r.bike ? 0 : bob;
      m.pivot.rotation.y = lk.yaw;
      m.pivot.rotation.z = lk.roll;
      m.pivot.rotation.x = lk.pitch + lk.wheelie;
      // a wheelie turns around the rear wheel, not around the middle of the bike
      const wc = 1 - Math.cos(lk.wheelie), ws = Math.sin(lk.wheelie);
      m.pivot.position.z = r.bike ? 1.3 * wc - 0.59 * ws : 0;
      if (r.bike) m.pivot.position.y += 1.3 * ws + 0.59 * wc;
      m.steer(lk.steer); m.lean(lk.roll);
      if (i === 0 && race.event && !r.grounded) { m.pivot.rotation.y += race.event.trick.spin; m.pivot.rotation.x -= race.event.trick.flip; }
      m.setBoost(r.boosting || r.padBoost > 0 ? 1 : clamp(r.input.throttle * 0.35 + r.speed / (r.stats.top * 3), 0, 0.5));
      m.spin(delta, r.speed);
      m.group.visible = !(r.invuln > 0 && Math.floor(t * 14) % 2 === 0 && r.stun > 0);
    });

    // ---------- trails, sparks, ambient motes
    const pa = particles.current;
    if (pa && !paused) {
      race.racers.forEach((r, i) => {
        if (r.speed < 6) return;
        const boost = r.boosting || r.padBoost > 0;
        const rep = boost ? 3 : 1;
        // exhaust trail: starts at the tail and falls back slowly, so it stays behind the vehicle instead of flying into the camera
        const w = r.bike ? 0.16 : 0.5, keep = r.speed * 0.86, back = r.bike ? -1.7 : -2.7;
        for (let k = 0; k < rep; k++) for (let side = -w; side <= w + 0.01; side += w * 2) {
          _p.copy(models[i].group.position).addScaledVector(r.fwd, back - Math.random() * 0.4).addScaledVector(r.lat, side).addScaledVector(r.normal, r.bike ? 0.7 : 0.5);
          const c = boost ? _off.set(1.0, 0.75, 0.35) : _off.set(0.35, 0.8, 1);
          const col = r.isPlayer ? c.set(accent.r + (boost ? 0.7 : 0.1), accent.g + (boost ? 0.5 : 0.1), accent.b + (boost ? 0.3 : 0.1)) : _off.set(0.55, 0.45, 1);
          pa.emit(_p.x, _p.y, _p.z, r.fwd.x * keep + (Math.random() - 0.5) * 1.5, r.fwd.y * keep + (Math.random() - 0.5) * 1.5, r.fwd.z * keep + (Math.random() - 0.5) * 1.5, col.x * 1.6, col.y * 1.6, col.z * 1.6, (boost ? 1.0 : 0.55) * (r.bike ? 0.75 : 1), boost ? 0.4 : 0.26);
        }
        const lc = race.event?.lightColor(r.id, state.clock.elapsedTime);
        if (lc) {
          _p.copy(models[i].group.position).addScaledVector(r.normal, 1.15);
          pa.emit(_p.x, _p.y, _p.z, 0, 0, 0, lc[0], lc[1], lc[2], 1.6, 0.2);
        }
        if (r.drifting) {
          _p.copy(models[i].group.position).addScaledVector(r.fwd, -1.6).addScaledVector(r.normal, 0.1);
          pa.emit(_p.x, _p.y, _p.z, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 1.8, 1.0, 0.3, 0.9, 0.35);
        }
      });
      if (p.speed > 10) {
        for (let k = 0; k < 2; k++) {
          const ang = Math.random() * Math.PI * 2, rad = Math.random() * (race.track.W - 1);
          _p.copy(p.pos).addScaledVector(p.fwd, 25 + Math.random() * 70).addScaledVector(p.lat, Math.cos(ang) * rad).addScaledVector(p.normal, Math.abs(Math.sin(ang)) * rad * 1.6);
          const c = motes[k];
          pa.emit(_p.x, _p.y, _p.z, 0, 0, 0, c.r * 1.8, c.g * 1.8, c.b * 1.8, 0.35, 2.2);
        }
      }
    }

    // ---------- chase camera
    const c = cam.current;
    const sf = clamp(p.speed / (p.stats.top * 1.1), 0, 1.5);
    frameInfo.speedF = sf; frameInfo.boost = p.boosting || p.padBoost > 0;
    const pos = models[0].group.position;
    _q.copy(models[0].group.quaternion);
    _fwd.set(0, 0, -1).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    const intro = race.phase === 'countdown' ? 1.2 + race.countdown * 0.9 : 0;
    const view = g.save.settings.camera, hood = view === 'hood' && race.phase !== 'countdown';
    const k = view === 'far' ? 1.38 : p.bike ? 0.72 : 1;
    c.h = damp(c.h, Math.max(0, p.h), 14, dt);
    const dist = (7.6 + sf * 2.0 + (frameInfo.boost ? 1.5 : 0)) * k + intro;
    const height = (2.9 + sf * 0.35) * (p.bike ? k * 1.05 : k) + c.h * 0.35 + intro * 0.25;
    if (hood && p.bike) { // the rider's eyes: moves with the lean and the wheelie, handlebars stay in view
      const pv = models[0].pivot;
      _desired.set(0, 2.24, 0.42).applyQuaternion(pv.quaternion).add(pv.position).applyQuaternion(_q).add(pos);
    } else if (hood) _desired.copy(pos).addScaledVector(_fwd, 0.7).addScaledVector(_up, 1.75);
    else _desired.copy(pos).addScaledVector(_fwd, -dist).addScaledVector(_up, height);
    if (!c.init) { c.pos.copy(_desired); c.up.copy(_up); c.init = true; }
    // keep the forward component locked (no trailing lag), spring only the perpendicular components
    _off.copy(c.pos).sub(_desired);
    const along = _off.dot(_fwd);
    _off.addScaledVector(_fwd, -along);
    _off.multiplyScalar(Math.exp(-(hood ? 40 : 9) * dt));
    c.pos.copy(_desired).add(_off);
    c.up.lerp(_up, 1 - Math.exp(-(hood ? 16 : 5.5) * dt)).normalize();
    c.shake = Math.max(0, c.shake - dt * 2.6);
    c.kick *= Math.exp(-6 * dt);
    camera.position.copy(c.pos);
    if (c.shake > 0.001) { // smooth wobble; random jumps every frame look like stutter
      const st = state.clock.elapsedTime * 38;
      camera.position.add(_v.set(Math.sin(st) + 0.5 * Math.sin(st * 1.7 + 1), Math.sin(st * 1.23 + 2) + 0.5 * Math.sin(st * 2.1), Math.sin(st * 0.9 + 4)).multiplyScalar(c.shake * 0.28));
    }
    // the horizon tips a little with the bike
    c.roll = damp(c.roll, p.bike ? looks.current[0].roll * (hood ? 0.55 : 0.14) : 0, 6, dt);
    camera.up.copy(c.up).applyAxisAngle(_fwd, -c.roll);
    _look.copy(pos).addScaledVector(_fwd, hood ? 30 : 14).addScaledVector(_up, hood ? 1.6 : 1.3);
    camera.lookAt(_look);
    models[0].firstPerson(hood);
    const tf = (hood ? 72 : 64) + sf * 17 + (frameInfo.boost ? 10 : 0) + c.kick;
    c.fov = damp(c.fov, tf, 6, dt);
    if (Math.abs(camera.fov - c.fov) > 0.02) { camera.fov = c.fov; camera.updateProjectionMatrix(); }

    vis.update(state.clock.elapsedTime, camera, race, Math.min(delta, 0.05));
    if (!paused) audio.engineUpdate(p.speed / p.stats.top, p.input.throttle, p.boosting, p.bike ? 1.3 : 1);

    // ---------- HUD (throttled ~15 Hz)
    hudT.current += dt;
    fpsRef.current.n++; fpsRef.current.t += dt;
    if (fpsRef.current.t >= 0.5) { fpsRef.current.v = Math.round(fpsRef.current.n / fpsRef.current.t); fpsRef.current.n = 0; fpsRef.current.t = 0; }
    if (hudT.current > (isTouch ? 0.12 : 0.066) || race.phase !== lastPhase.current) {
      hudT.current = 0; lastPhase.current = race.phase;
      const ch = race.challenge;
      const next = race.gates[ch.nextGate];
      useHud.setState({
        speed: Math.round(p.speed * 3.6),
        lap: p.lap, laps: race.laps, place: p.place, total: race.racers.length,
        time: race.time, lapTime: race.time - p.lapStart,
        boost: clamp(p.boostEnergy / p.stats.boost, 0, 1), boosting: p.boosting,
        surf: p.surf, transit: p.transit, progress: race.progress(), phase: race.phase,
        bestLap: isFinite(p.bestLap) ? p.bestLap : null, mode: race.mode, fps: fpsRef.current.v,
        event: race.event ? race.event.hud() : null,
        coins: race.coinCount, slip: p.slip > 0.5, wheelie: p.wheelieNow, ghost: race.ghostDelta(),
        gateInfo: race.mode === 'challenge' ? { score: ch.score, combo: ch.combo, hit: ch.hit, missed: ch.nextGate - ch.hit, total: ch.total, nextSurface: next ? next.surface : -1, nextIdx: ch.nextGate, lastOk: ch.lastGateOk } : null,
      });
    }
  });
  return null;
}


/** One cheap spot light on the player's car so the road ahead is lit in the dark / rain. */
function Headlights({ model, intensity }: { model: CarModel; intensity: number }) {
  useEffect(() => {
    const spot = new THREE.SpotLight('#cfe8ff', 120 * intensity, 90, 0.5, 0.7, 1.4);
    spot.position.set(0, 0.6, -1.2);
    const target = new THREE.Object3D();
    target.position.set(0, -0.2, -30);
    model.group.add(spot, target);
    spot.target = target;
    return () => { model.group.remove(spot, target); spot.dispose(); };
  }, [model, intensity]);
  return null;
}
