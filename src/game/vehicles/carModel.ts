import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BikeDesign, CarDesign } from './cars';
import { createGlowMaterial } from '../effects/materials';

export interface CarModel {
  group: THREE.Group; // world transform target
  pivot: THREE.Group; // cosmetic yaw / lean / pitch
  bike: boolean;
  setBoost(b: number): void; // 0..1 flame strength
  spin(dt: number, speed: number): void; // roll the wheels
  steer(a: number): void; // -1..1, turns the front wheel(s)
  lean(a: number): void; // rider hangs off the bike (radians)
  firstPerson(on: boolean): void; // hides what would block the driver's view
  setGhost(): void; // see-through version for time-trial ghosts
  dispose(): void;
}

/**
 * Every vehicle is described once as a "blueprint": small primitive parts, merged into ONE mesh per material.
 * That keeps a car at ~15 draw calls instead of ~60, which matters a lot on phones.
 * Parts are written with +z = front; `bake` turns them so that the front faces -z (the driving direction).
 */
type Mat = 'body' | 'dark' | 'glass' | 'neon' | 'light' | 'tail' | 'tire' | 'suit';
type Where = 'main' | 'front' | 'rider';
type V3 = [number, number, number];
interface Blueprint {
  meshes: { where: Where; mat: Mat; geo: THREE.BufferGeometry }[];
  wheel: { mat: Mat; geo: THREE.BufferGeometry }[];
  rearWheel: { mat: Mat; geo: THREE.BufferGeometry }[];
  wheels: { x: number; z: number; r: number; front: boolean }[];
  flames: { p: V3; s: number }[];
  frontPivot: V3; riderPivot: V3;
  glow: [number, number];
  bike: boolean;
}

const FLIP = new THREE.Matrix4().makeRotationY(Math.PI);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

class Builder {
  private bins = new Map<string, THREE.BufferGeometry[]>();
  constructor(private scale = 1) {}
  put(where: Where, mat: Mat, geo: THREE.BufferGeometry, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scl: V3 = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(_m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _s.set(...scl)));
    const key = where + '|' + mat;
    (this.bins.get(key) ?? this.bins.set(key, []).get(key)!).push(g);
  }
  box(where: Where, mat: Mat, w: number, h: number, d: number, pos: V3, rot?: V3) { this.put(where, mat, new THREE.BoxGeometry(w, h, d), pos, rot); }
  ball(where: Where, mat: Mat, r: number, pos: V3, scl: V3 = [1, 1, 1], rot?: V3) { this.put(where, mat, new THREE.SphereGeometry(r, 14, 10), pos, rot, scl); }
  /** round bar from a to b */
  limb(where: Where, mat: Mat, a: V3, b: V3, r1: number, r2 = r1, seg = 8) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va), len = d.length();
    const g = new THREE.CylinderGeometry(r2, r1, len, seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    const mid = va.add(vb).multiplyScalar(0.5);
    this.put(where, mat, g, [mid.x, mid.y, mid.z]);
  }
  /** the same bar on the left and right side */
  pair(where: Where, mat: Mat, a: V3, b: V3, r1: number, r2 = r1) { this.limb(where, mat, a, b, r1, r2); this.limb(where, mat, [-a[0], a[1], a[2]], [-b[0], b[1], b[2]], r1, r2); }
  /** side profile [z, y][] extruded across the width */
  slab(where: Where, mat: Mat, pts: [number, number][], width: number, bevel = 0.05) {
    const sh = new THREE.Shape();
    pts.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
    g.rotateY(-Math.PI / 2); g.translate(width / 2, 0, 0);
    this.put(where, mat, g);
  }
  bake(pivots: Record<Where, V3>) {
    const out: Blueprint['meshes'] = [];
    for (const [key, list] of this.bins) {
      const [where, mat] = key.split('|') as [Where, Mat];
      const g = mergeGeometries(list)!;
      const pv = pivots[where];
      g.translate(-pv[0], -pv[1], -pv[2]);
      g.applyMatrix4(FLIP);
      g.scale(this.scale, this.scale, this.scale);
      out.push({ where, mat, geo: g });
    }
    return out;
  }
}

function wheelParts(r: number, width: number, spokes: number): Blueprint['wheel'] {
  const b = new Builder();
  const side: V3 = [0, 0, Math.PI / 2];
  b.put('main', 'tire', new THREE.CylinderGeometry(r, r, width * 0.7, 22, 1, true), [0, 0, 0], side);
  // rounded shoulders
  for (const s of [1, -1]) b.put('main', 'tire', new THREE.CylinderGeometry(s > 0 ? r * 0.86 : r, s > 0 ? r : r * 0.86, width * 0.15, 22, 1, true), [-s * width * 0.425, 0, 0], side);
  for (const s of [1, -1]) b.put('main', 'tire', new THREE.RingGeometry(r * 0.62, r * 0.87, 22), [s * width * 0.5, 0, 0], [0, (s * Math.PI) / 2, 0]);
  for (const s of [1, -1]) b.put('main', 'neon', new THREE.TorusGeometry(r * 0.66, 0.03, 5, 22), [s * width * 0.42, 0, 0], [0, Math.PI / 2, 0]);
  b.put('main', 'neon', new THREE.CylinderGeometry(r * 0.14, r * 0.14, width * 1.04, 8), [0, 0, 0], side);
  for (let k = 0; k < spokes; k++) b.put('main', 'dark', new THREE.BoxGeometry(width * 0.7, 0.05, r * 1.28), [0, 0, 0], [(k / spokes) * Math.PI, 0, 0]);
  return b.bake({ main: [0, 0, 0], front: [0, 0, 0], rider: [0, 0, 0] }).map(({ mat, geo }) => ({ mat, geo }));
}

// ---------------------------------------------------------------- cars
type CarOnly = Exclude<CarDesign, BikeDesign>;
const PROFILES: Record<CarOnly, { pts: [number, number][]; width: number }> = {
  viper: { pts: [[-2.1, 0.12], [2.0, 0.08], [2.35, 0.26], [1.9, 0.5], [0.75, 0.62], [0.2, 0.9], [-0.7, 0.92], [-1.4, 0.68], [-2.15, 0.72], [-2.22, 0.4]], width: 1.5 },
  phantom: { pts: [[-2.5, 0.1], [2.5, 0.06], [3.0, 0.2], [1.7, 0.4], [0.5, 0.5], [-0.1, 0.78], [-1.0, 0.8], [-2.0, 0.55], [-2.55, 0.6]], width: 1.25 },
  bulwark: { pts: [[-2.0, 0.14], [1.9, 0.14], [2.15, 0.42], [1.7, 0.66], [0.6, 0.82], [0.2, 1.18], [-1.0, 1.2], [-1.6, 0.98], [-2.05, 1.0]], width: 1.7 },
  nova: { pts: [[-1.9, 0.18], [-1.2, 0.08], [0.8, 0.08], [1.9, 0.24], [2.2, 0.4], [1.6, 0.58], [0.5, 0.86], [-0.5, 1.0], [-1.4, 0.9], [-2.0, 0.6]], width: 1.45 },
  eclipse: { pts: [[-2.3, 0.1], [2.0, 0.06], [2.9, 0.18], [1.6, 0.36], [0.6, 0.46], [-0.2, 0.72], [-1.2, 0.74], [-2.4, 0.5]], width: 1.35 },
};

function carBlueprint(design: CarOnly): Blueprint {
  const b = new Builder();
  const prof = PROFILES[design];
  const w = prof.width;
  b.slab('main', 'body', prof.pts.map(([z, y]) => [z, y + 0.2]), w, 0.1);
  b.box('main', 'glass', w * 0.62, 0.22, 1.05, [0, design === 'bulwark' ? 1.28 : 0.98, design === 'bulwark' ? -0.4 : design === 'phantom' ? -0.5 : -0.2]);
  const len = design === 'phantom' ? 4.6 : 4.0;
  b.box('main', 'dark', w + 0.2, 0.1, len, [0, 0.18, 0]);
  for (const s of [1, -1]) b.box('main', 'neon', 0.08, 0.05, len - 0.4, [s * (w / 2 + 0.12), 0.22, 0]);
  const flames: Blueprint['flames'] = [];
  const exhaust = (x: number, y: number, z: number, r = 0.3, s = 1) => {
    b.limb('main', 'dark', [x, y, z + 0.35], [x, y, z - 0.35], r * 0.8, r, 10);
    b.limb('main', 'neon', [x, y, z + 0.3], [x, y, z - 0.37], r * 0.62, r * 0.7, 10);
    flames.push({ p: [x, y, z - 0.35], s });
  };
  switch (design) {
    case 'viper':
      for (const s of [1, -1]) { b.box('main', 'body', 0.55, 0.32, 2.3, [s * 1.1, 0.34, 0.2]); b.box('main', 'dark', 0.1, 0.45, 0.2, [s * 0.8, 0.98, -2.0]); exhaust(s * 0.5, 0.5, -2.35); }
      b.box('main', 'neon', 2.7, 0.06, 0.55, [0, 0.3, 2.0]);
      b.box('main', 'body', 2.3, 0.1, 0.5, [0, 1.22, -2.0]);
      break;
    case 'phantom':
      for (const s of [1, -1]) { b.box('main', 'body', 0.3, 0.9, 1.2, [s * 0.55, 1.05, -2.0]); b.box('main', 'neon', 0.06, 0.05, 1.0, [s * 0.55, 1.52, -2.0]); }
      b.box('main', 'dark', 2.2, 0.06, 0.7, [0, 0.28, 2.1]);
      exhaust(0, 0.5, -2.75, 0.38, 1.3);
      break;
    case 'bulwark':
      for (const s of [1, -1]) { b.box('main', 'dark', 0.7, 0.55, 2.6, [s * 1.2, 0.5, 0]); b.box('main', 'neon', 0.12, 0.2, 1.8, [s * 1.58, 0.6, 0]); exhaust(s * 0.65, 0.65, -2.3, 0.34, 1.2); }
      b.box('main', 'body', 2.9, 0.18, 0.7, [0, 1.45, -1.95]);
      break;
    case 'nova':
      for (const s of [1, -1]) { b.box('main', 'neon', 0.12, 0.05, 1.6, [s * 0.55, 1.02, 0.4]); b.box('main', 'body', 0.9, 0.05, 0.5, [s * 0.95, 0.6, 1.2]); }
      b.put('main', 'neon', new THREE.TorusGeometry(0.5, 0.09, 8, 20), [0, 0.62, -2.15]);
      flames.push({ p: [0, 0.62, -2.2], s: 1.5 });
      break;
    case 'eclipse':
      for (const s of [1, -1]) { b.box('main', 'dark', 1.3, 0.05, 1.3, [s * 1.15, 0.78, -1.4], [0, 0, s * 0.18]); b.box('main', 'neon', 1.3, 0.04, 0.05, [s * 1.15, 0.86, -2.04], [0, 0, s * 0.18]); exhaust(s * 0.4, 0.45, -2.5, 0.28, 1.1); }
      b.box('main', 'neon', 0.08, 0.04, 3.4, [0, 0.62, 0.6]);
      break;
  }
  const r = { viper: 0.42, phantom: 0.4, bulwark: 0.56, nova: 0.42, eclipse: 0.4 }[design];
  const fz = { viper: 1.35, phantom: 1.7, bulwark: 1.2, nova: 1.2, eclipse: 1.6 }[design];
  const rz = { viper: -1.3, phantom: -1.7, bulwark: -1.2, nova: -1.2, eclipse: -1.6 }[design];
  const wx = w / 2 + 0.24;
  const wheels: Blueprint['wheels'] = [];
  for (const x of [wx, -wx]) for (const z of [fz, rz]) {
    wheels.push({ x, z, r, front: z === fz });
    b.box('main', 'body', 0.5, 0.06, r * 2 + 0.35, [x, r * 2 + 0.04, z]);
  }
  const tipF = { viper: [2.35, 0.46], phantom: [3.0, 0.4], bulwark: [2.15, 0.62], nova: [2.2, 0.6], eclipse: [2.9, 0.38] }[design];
  const tipR = { viper: [-2.22, 0.8], phantom: [-2.55, 0.62], bulwark: [-2.05, 1.05], nova: [-2.0, 0.85], eclipse: [-2.4, 0.66] }[design];
  b.box('main', 'light', w * 0.8, 0.07, 0.08, [0, tipF[1], tipF[0] + 0.1]);
  b.box('main', 'tail', w * 0.92, 0.09, 0.08, [0, tipR[1], tipR[0] - 0.12]);
  const wheel = wheelParts(r, 0.36, 5);
  return { meshes: b.bake({ main: [0, 0, 0], front: [0, 0, 0], rider: [0, 0, 0] }), wheel, rearWheel: wheel, wheels, flames, frontPivot: [0, 0, 0], riderPivot: [0, 0, 0], glow: [4.5, 6.2], bike: false };
}

// ---------------------------------------------------------------- bikes
const BIKE_SCALE = 1.18;
interface RiderPose { hip: V3; chest: V3; head: V3; hand: V3; knee: V3; foot: V3 }
const TUCK: RiderPose = { hip: [0.15, 1.2, -0.52], chest: [0, 1.6, 0.06], head: [0, 1.79, 0.34], hand: [0.36, 1.23, 0.74], knee: [0.36, 0.98, 0.12], foot: [0.27, 0.58, -0.42] };
const UPRIGHT: RiderPose = { hip: [0.15, 1.12, -0.42], chest: [0, 1.72, -0.18], head: [0, 2.04, -0.06], hand: [0.42, 1.4, 0.5], knee: [0.36, 1.02, 0.2], foot: [0.28, 0.56, -0.08] };
const CRUISE: RiderPose = { hip: [0.16, 0.98, -0.52], chest: [0, 1.6, -0.42], head: [0, 1.93, -0.34], hand: [0.46, 1.5, 0.36], knee: [0.4, 1.0, 0.24], foot: [0.34, 0.5, 0.72] };

function rider(b: Builder, p: RiderPose) {
  const side = (v: V3, s: number): V3 => [v[0] * s, v[1], v[2]];
  const hipC: V3 = [0, p.hip[1], p.hip[2]];
  b.limb('rider', 'suit', hipC, p.chest, 0.19, 0.24, 10);
  b.ball('rider', 'suit', 0.24, p.chest, [1.1, 0.85, 0.9]);
  b.ball('rider', 'suit', 0.2, hipC, [1.15, 0.9, 1]);
  // glowing spine: this is what the player sees from behind
  const back = new THREE.Vector3(...p.chest).sub(new THREE.Vector3(...hipC)).normalize();
  const nx = -back.y, nz = back.z; // points up/back, away from the bike
  for (const x of [0.07, -0.07]) b.limb('rider', 'neon', [x, hipC[1] + nz * 0.2, hipC[2] + nx * 0.2], [x, p.chest[1] + nz * 0.235, p.chest[2] + nx * 0.235], 0.022);
  for (const s of [1, -1]) {
    const sh: V3 = [s * 0.25, p.chest[1] + 0.03, p.chest[2] + 0.02], hand = side(p.hand, s);
    const el: V3 = [s * 0.46, (sh[1] + hand[1]) / 2 - 0.05, (sh[2] + hand[2]) / 2 - 0.08];
    b.limb('rider', 'suit', sh, el, 0.085, 0.07); b.limb('rider', 'suit', el, hand, 0.07, 0.055);
    b.ball('rider', 'suit', 0.1, sh); b.ball('rider', 'neon', 0.05, el); b.ball('rider', 'dark', 0.075, hand);
    const hip = side(p.hip, s), knee = side(p.knee, s), foot = side(p.foot, s);
    b.limb('rider', 'suit', hip, knee, 0.13, 0.1); b.limb('rider', 'suit', knee, foot, 0.1, 0.075);
    b.ball('rider', 'suit', 0.105, knee); b.ball('rider', 'neon', 0.05, [knee[0] + s * 0.07, knee[1], knee[2] + 0.04]);
    b.box('rider', 'dark', 0.12, 0.11, 0.32, [foot[0], foot[1] - 0.05, foot[2] + 0.07]);
  }
  // helmet
  const [, hy, hz] = p.head;
  b.limb('rider', 'suit', p.chest, p.head, 0.1);
  b.ball('rider', 'body', 0.215, p.head, [0.95, 1.05, 1.12]);
  b.ball('rider', 'glass', 0.19, [0, hy + 0.01, hz + 0.075], [0.98, 0.62, 1.05]);
  b.box('rider', 'neon', 0.045, 0.03, 0.34, [0, hy + 0.222, hz - 0.03]);
  b.box('rider', 'neon', 0.2, 0.03, 0.03, [0, hy - 0.02, hz - 0.24]);
}

function bikeBlueprint(design: BikeDesign): Blueprint {
  const b = new Builder(BIKE_SCALE);
  const long = design === 'titan';
  const fr = 0.5, rr = long ? 0.52 : 0.5;
  const fz = long ? 1.72 : 1.22, rz = long ? -1.12 : -1.1;
  const headY = long ? 1.22 : 1.2, headZ = long ? 0.72 : 0.76;
  const pose = design === 'titan' ? CRUISE : design === 'spark' ? UPRIGHT : TUCK;
  const flames: Blueprint['flames'] = [];

  // ---- frame, engine, swingarm
  b.pair('main', 'dark', [0.13, headY - 0.1, headZ - 0.08], [0.17, 0.72, -0.35], 0.05);
  b.pair('main', 'dark', [0.13, headY - 0.18, headZ - 0.05], [0.16, 0.42, 0.25], 0.04);
  b.pair('main', 'dark', [0.21, rr, rz], [0.15, 0.68, -0.28], 0.055);
  b.box('main', 'dark', 0.42, 0.46, 0.62, [0, 0.62, 0.1]);
  for (const y of [0.5, 0.6, 0.7]) b.box('main', 'neon', 0.45, 0.022, 0.42, [0, y, 0.12]);
  b.limb('main', 'dark', [-0.27, 0.56, -0.12], [0.27, 0.56, -0.12], 0.14, 0.14, 12);
  b.limb('main', 'neon', [-0.28, 0.56, -0.12], [0.28, 0.56, -0.12], 0.06, 0.06, 10);
  b.pair('main', 'dark', [0.2, 0.52, -0.3], [0.34, 0.52, -0.3], 0.03);

  // ---- tank, seat, tail
  if (long) {
    b.ball('main', 'body', 0.3, [0, 1.08, 0.3], [0.85, 0.62, 1.5], [0.18, 0, 0]);
    b.box('main', 'dark', 0.36, 0.1, 0.62, [0, 0.88, -0.5]);
    b.box('main', 'dark', 0.26, 0.42, 0.08, [0, 1.12, -0.86], [-0.25, 0, 0]);
    b.slab('main', 'body', [[-0.55, 0.92], [-1.1, 1.1], [-1.62, 0.92], [-1.72, 0.62], [-1.6, 0.6], [-1.48, 0.86], [-1.1, 1.0], [-0.6, 0.82]], 0.36, 0.03);
  } else {
    b.ball('main', 'body', 0.3, [0, 1.1, 0.24], [0.86, 0.66, 1.45], [0.14, 0, 0]);
    b.box('main', 'dark', 0.28, 0.08, 0.62, [0, 1.06, -0.42], [0.1, 0, 0]);
    const up = design === 'raptor' ? 0.14 : design === 'bolt' ? 0.06 : 0;
    b.slab('main', 'body', [[-0.3, 1.1], [-0.85, 1.24 + up], [-1.4, 1.34 + up], [-1.34, 1.22 + up], [-0.85, 1.02 + up / 2], [-0.3, 0.92]], 0.2, 0.05);
  }
  b.box('main', 'neon', 0.05, 0.05, 1.1, [0.24, 0.4, -0.05]); b.box('main', 'neon', 0.05, 0.05, 1.1, [-0.24, 0.4, -0.05]);

  // ---- front end (turns with the handlebar)
  b.pair('front', 'dark', [0.15, fr, fz], [0.13, headY + 0.08, headZ], 0.045, 0.04);
  b.pair('front', 'neon', [0.15, fr + 0.04, fz - 0.02], [0.145, fr + 0.3, fz - (fz - headZ) * 0.42], 0.055, 0.052);
  b.box('front', 'dark', 0.36, 0.07, 0.14, [0, headY + 0.06, headZ]);
  const hand = pose.hand;
  b.limb('front', 'dark', [-hand[0] - 0.08, hand[1], hand[2]], [hand[0] + 0.08, hand[1], hand[2]], 0.028);
  if (long || design === 'spark') b.pair('front', 'dark', [0.08, headY + 0.08, headZ], [hand[0] * 0.7, hand[1], hand[2]], 0.026);
  b.pair('front', 'neon', [hand[0] + 0.02, hand[1], hand[2]], [hand[0] + 0.1, hand[1], hand[2]], 0.04);
  { const g = new THREE.TorusGeometry(fr + 0.07, 0.07, 6, 12, Math.PI * 0.62); g.rotateY(-Math.PI / 2); g.scale(1.5, 1, 1); b.put('front', 'body', g, [0, fr, fz], [-0.32, 0, 0]); }

  // ---- fairings, lights, exhausts
  const exhaust = (a: V3, c: V3, r: number, s: number) => { b.limb('main', 'dark', a, c, r * 0.85, r, 10); b.limb('main', 'neon', [c[0], c[1], c[2] + 0.02], [c[0], c[1], c[2] - 0.03], r * 0.72, r * 0.72, 10); flames.push({ p: c, s }); };
  if (design === 'spark') {
    b.limb('front', 'dark', [0, headY + 0.02, headZ + 0.14], [0, headY + 0.02, headZ + 0.34], 0.12, 0.15, 14);
    b.limb('front', 'light', [0, headY + 0.02, headZ + 0.33], [0, headY + 0.02, headZ + 0.36], 0.12, 0.12, 14);
    b.slab('main', 'body', [[0.72, 1.02], [0.5, 1.06], [0.3, 0.78], [0.5, 0.72]], 0.42, 0.03);
    exhaust([0.24, 0.44, 0.1], [0.28, 0.74, -1.18], 0.09, 0.75);
    b.box('main', 'tail', 0.26, 0.08, 0.05, [0, 1.28, -1.44]);
  } else if (design === 'titan') {
    b.limb('front', 'dark', [0, headY - 0.02, headZ + 0.12], [0, headY - 0.02, headZ + 0.36], 0.12, 0.17, 14);
    b.limb('front', 'light', [0, headY - 0.02, headZ + 0.35], [0, headY - 0.02, headZ + 0.38], 0.14, 0.14, 14);
    for (const y of [0.36, 0.52]) exhaust([0.26, y, 0.2], [0.36, y + 0.04, -1.5], 0.085, 0.7);
    for (const y of [0.36, 0.52]) exhaust([-0.26, y, 0.2], [-0.36, y + 0.04, -1.5], 0.085, 0.7);
    b.box('main', 'tail', 0.4, 0.09, 0.05, [0, 0.98, -1.74]);
    for (const s of [1, -1]) b.slab('main', 'dark', [[-0.7, 0.92], [-1.35, 0.92], [-1.4, 0.62], [-0.8, 0.6]].map(([z, y]) => [z, y] as [number, number]), 0.03, 0.03), void s;
  } else {
    const rap = design === 'raptor';
    // nose + windscreen
    b.slab('main', 'body', [[1.4, 1.0], [1.12, 1.25], [0.66, 1.4], [0.46, 1.18], [0.56, 0.92], [1.1, 0.88]], rap ? 0.36 : 0.4, 0.06);
    b.slab('main', 'glass', [[1.06, 1.3], [0.7, 1.64], [0.6, 1.58], [0.66, 1.42]], 0.26, 0.04);
    // side panels / belly
    b.slab('main', 'body', rap ? [[0.95, 0.95], [0.5, 1.05], [0.0, 0.88], [-0.55, 0.36], [-0.25, 0.27], [0.5, 0.28], [0.82, 0.55]] : [[0.95, 0.95], [0.55, 1.04], [0.15, 0.86], [0.05, 0.56], [0.45, 0.5], [0.8, 0.66]], 0.44, 0.05);
    for (const s of [1, -1]) {
      b.box('main', 'light', 0.12, 0.05, 0.05, [s * 0.12, 1.08, 1.43], [0, 0, s * 0.35]);
      b.box('main', 'neon', 0.02, 0.05, 0.85, [s * 0.3, rap ? 0.6 : 0.8, 0.42], [rap ? -0.62 : -0.35, 0, 0]);
      if (rap) { b.box('main', 'dark', 0.24, 0.025, 0.2, [s * 0.36, 0.9, 1.0], [0, 0, s * -0.3]); b.box('main', 'neon', 0.02, 0.09, 0.2, [s * 0.48, 0.9, 1.0]); exhaust([s * 0.1, 1.02, -0.5], [s * 0.13, 1.28, -1.36], 0.075, 0.85); }
    }
    if (!rap) exhaust([0.24, 0.5, -0.1], [0.32, 0.92, -1.24], 0.1, 0.9);
    b.box('main', 'tail', 0.26, 0.06, 0.05, [0, rap ? 1.5 : 1.39, -1.46]);
  }
  rider(b, pose);
  const pivots: Record<Where, V3> = { main: [0, 0, 0], front: [0, headY, headZ], rider: [0, pose.hip[1] - 0.1, pose.hip[2]] };
  return {
    meshes: b.bake(pivots),
    wheel: wheelParts(fr, 0.2, 3), rearWheel: wheelParts(rr, long ? 0.4 : 0.3, 3),
    wheels: [{ x: 0, z: fz, r: fr, front: true }, { x: 0, z: rz, r: rr, front: false }],
    flames, frontPivot: pivots.front, riderPivot: pivots.rider, glow: [2.4, 4.6], bike: true,
  };
}

const BIKES = new Set<CarDesign>(['spark', 'bolt', 'titan', 'raptor']);
const blueprints = new Map<CarDesign, Blueprint>();
function blueprint(design: CarDesign) {
  let bp = blueprints.get(design);
  if (!bp) { bp = BIKES.has(design) ? bikeBlueprint(design as BikeDesign) : carBlueprint(design as CarOnly); blueprints.set(design, bp); }
  return bp;
}

const planeGeo = new THREE.PlaneGeometry(1, 1);
// flame: points backwards (+z) and fades out towards the tip (vertex colours + additive blending)
const coneGeo = (() => {
  const g = new THREE.ConeGeometry(0.3, 2.2, 10, 4, true); g.rotateX(Math.PI / 2); g.translate(0, 0, 1.1);
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(Math.pow(Math.max(0, 1 - p.getZ(i) / 2.2), 1.5), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
})();

export function buildCar(design: CarDesign, primary: string, accent: string): CarModel {
  const bp = blueprint(design);
  const k = bp.bike ? BIKE_SCALE : 1;
  const group = new THREE.Group(), pivot = new THREE.Group();
  group.add(pivot);
  pivot.rotation.order = 'YXZ';
  const acc = new THREE.Color(accent);
  const mats: Record<Mat, THREE.Material> = {
    body: new THREE.MeshStandardMaterial({ color: primary, metalness: 0.55, roughness: 0.32, emissive: acc.clone().multiplyScalar(0.13) }),
    dark: new THREE.MeshStandardMaterial({ color: '#141824', metalness: 0.6, roughness: 0.42 }),
    glass: new THREE.MeshStandardMaterial({ color: '#05070d', metalness: 0.6, roughness: 0.08, emissive: acc.clone().multiplyScalar(0.03) }),
    neon: new THREE.MeshBasicMaterial({ color: acc.clone().multiplyScalar(2), toneMapped: false }),
    light: new THREE.MeshBasicMaterial({ color: new THREE.Color('#dff6ff').multiplyScalar(3), toneMapped: false }),
    tail: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1f3d').multiplyScalar(2.5), toneMapped: false }),
    tire: new THREE.MeshStandardMaterial({ color: '#0b0d13', metalness: 0.2, roughness: 0.85 }),
    suit: new THREE.MeshStandardMaterial({ color: '#2c3450', metalness: 0.15, roughness: 0.7, emissive: acc.clone().multiplyScalar(0.05) }),
  };
  // front-facing position after the flip: x -> -x, z -> -z
  const at = (o: THREE.Object3D, p: V3) => { o.position.set(-p[0] * k, p[1] * k, -p[2] * k); return o; };
  const front = new THREE.Group(), riderG = new THREE.Group();
  at(front, bp.frontPivot); at(riderG, bp.riderPivot);
  pivot.add(front, riderG);
  const parents: Record<Where, THREE.Group> = { main: pivot, front, rider: riderG };
  for (const m of bp.meshes) parents[m.where].add(new THREE.Mesh(m.geo, mats[m.mat]));

  const wheels: { g: THREE.Group; r: number }[] = [], turning: THREE.Group[] = [];
  for (const w of bp.wheels) {
    const holder = new THREE.Group(), spin = new THREE.Group();
    spin.scale.setScalar(k);
    for (const m of w.front ? bp.wheel : bp.rearWheel) spin.add(new THREE.Mesh(m.geo, mats[m.mat]));
    holder.add(spin);
    if (bp.bike && w.front) { holder.position.set(0, (w.r - bp.frontPivot[1]) * k, -(w.z - bp.frontPivot[2]) * k); front.add(holder); }
    else { at(holder, [w.x, w.r, w.z]); pivot.add(holder); if (w.front) turning.push(holder); }
    wheels.push({ g: spin, r: w.r * k });
  }

  const flameMat = new THREE.MeshBasicMaterial({ color: acc.clone().multiplyScalar(1.6), transparent: true, opacity: 0.7, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const flames = bp.flames.map((f) => { const m = new THREE.Mesh(coneGeo, flameMat); at(m, f.p); m.scale.set(f.s * 0.8, f.s * 0.8, 1); m.renderOrder = 4; pivot.add(m); return m; });
  const glowMat = createGlowMaterial(accent, 0.8);
  const glow = new THREE.Mesh(planeGeo, glowMat);
  glow.rotation.x = -Math.PI / 2; glow.scale.set(bp.glow[0], bp.glow[1], 1); glow.position.y = 0.02; glow.renderOrder = 4; // the road is see-through and drawn at order 2-3
  group.add(glow); // stays flat on the road while the bike leans

  let ghost = false;
  let holo: THREE.Material | null = null;
  return {
    group, pivot, bike: bp.bike,
    setBoost(b) {
      const s = (bp.bike ? 0.3 : 0.45) + b * (bp.bike ? 1.0 : 1.3);
      for (const f of flames) f.scale.z = s * (0.85 + Math.random() * 0.3);
      flameMat.opacity = (0.3 + b * 0.55) * (ghost ? 0.35 : 1);
    },
    spin(dt, speed) { for (const w of wheels) w.g.rotation.x -= (speed * dt) / w.r; },
    steer(a) { if (bp.bike) front.rotation.y = -a * 0.16; else for (const t of turning) t.rotation.y = -a * 0.3; },
    lean(a) { if (bp.bike) { riderG.rotation.z = a * 0.35; riderG.position.x = -a * 0.22 * k; } },
    firstPerson(on) { if (bp.bike) riderG.visible = !on; else pivot.visible = !on; },
    setGhost() {
      ghost = true;
      // hologram: one glowing see-through material for everything
      holo = new THREE.MeshBasicMaterial({ color: acc.clone().lerp(new THREE.Color('#ffffff'), 0.35), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
      glow.visible = false;
      group.traverse((o) => { o.renderOrder = 5; const m = o as THREE.Mesh; if (m.isMesh && m !== glow && !flames.some((f) => f === o)) m.material = holo!; });
    },
    dispose() { Object.values(mats).forEach((m) => m.dispose()); flameMat.dispose(); glowMat.dispose(); holo?.dispose(); },
  };
}
