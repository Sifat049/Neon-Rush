import { DriveInput, emptyInput } from '../game/core/types';

/** Merges keyboard + touch (+ gamepad) into one DriveInput. Edge-triggered gravity pulses are consumed once. */
const keys = new Set<string>();
export const touch = { left: false, right: false, gas: false, brake: false, jump: false, boost: false, drift: false };
/** Analog touch steering (-1..1): the sliding stick writes `stick`, the motion sensor writes `tilt`. */
export const analog = { stick: 0, tilt: 0 };
/** Set by the touch overlay while it is on screen. */
export const touchMode = { active: false, autoGas: false, tilt: false };

// ---- tilt steering (hold the phone like a steering wheel)
const FULL_TILT = (24 * Math.PI) / 180;
let tiltOff: (() => void) | null = null;
/** Roll of the phone around the axis that points out of the screen, in radians. Right = positive. Pure, so it can be tested. */
export function tiltRoll(ax: number, ay: number, screenAngle: number) {
  // sensor axes are fixed to the portrait phone; turn them into "right of the screen" / "up on the screen"
  const a = (screenAngle * Math.PI) / 180;
  const right = ax * Math.cos(a) - ay * Math.sin(a), up = ax * Math.sin(a) + ay * Math.cos(a);
  return Math.atan2(-right, Math.max(2.5, Math.abs(up)));
}
export async function startTilt(sens: number, invert: boolean) {
  stopTilt();
  const DM = typeof DeviceMotionEvent !== 'undefined' ? (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }) : null;
  if (!DM) return false;
  try { if (DM.requestPermission && (await DM.requestPermission()) !== 'granted') return false; } catch { return false; }
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const sign = (ios ? -1 : 1) * (invert ? -1 : 1); // iOS reports gravity with the opposite sign
  const on = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null) return;
    const angle = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 90;
    const v = Math.max(-1, Math.min(1, (tiltRoll(g.x, g.y, angle) * sign * sens) / FULL_TILT));
    const dead = Math.abs(v) < 0.06 ? 0 : (v - Math.sign(v) * 0.06) / 0.94;
    analog.tilt += (dead - analog.tilt) * 0.35; // low-pass: hides hand tremor
  };
  window.addEventListener('devicemotion', on);
  tiltOff = () => { window.removeEventListener('devicemotion', on); analog.tilt = 0; };
  return true;
}
export function stopTilt() { tiltOff?.(); tiltOff = null; }

/** Digital steering ramps up instead of jumping from 0 to full lock, so taps make small corrections. */
export function rampSteer(cur: number, target: number, dt: number) {
  const back = target === 0 || Math.sign(target) !== Math.sign(cur);
  const step = (back ? 14 : 8) * dt;
  return Math.abs(target - cur) <= step ? target : cur + Math.sign(target - cur) * step;
}
let pulseL = false, pulseR = false;
let onPause: (() => void) | null = null;
let onFullscreen: (() => void) | null = null;
let onRestart: (() => void) | null = null;
let onCamera: (() => void) | null = null;

export function pulseGravity(dir: 'left' | 'right') { if (dir === 'left') pulseL = true; else pulseR = true; }
const out = emptyInput();

const BLOCK = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

function down(e: KeyboardEvent) {
  if (BLOCK.has(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyQ') pulseL = true;
  if (e.code === 'KeyE') pulseR = true;
  if (e.code === 'Escape' || e.code === 'KeyP') onPause?.();
  if (e.code === 'KeyR' && e.shiftKey) onRestart?.();
  if (e.code === 'KeyF') onFullscreen?.();
  if (e.code === 'KeyV') onCamera?.();
}
function up(e: KeyboardEvent) { keys.delete(e.code); }
function blur() { keys.clear(); analog.stick = 0; for (const k in touch) (touch as Record<string, boolean>)[k] = false; }

export function attachInput(handlers: { pause: () => void; fullscreen: () => void; restart: () => void; camera: () => void }) {
  onPause = handlers.pause; onFullscreen = handlers.fullscreen; onRestart = handlers.restart; onCamera = handlers.camera;
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    keys.clear();
  };
}

let padPrev = { l: false, r: false };
let steerNow = 0;
export function readInput(dt = 1 / 60): DriveInput {
  const k = (...c: string[]) => c.some((x) => keys.has(x));
  let steer = (k('KeyD', 'ArrowRight') || touch.right ? 1 : 0) - (k('KeyA', 'ArrowLeft') || touch.left ? 1 : 0);
  let isAnalog = false;
  if (steer === 0 && touchMode.active) {
    if (analog.stick !== 0) { steer = analog.stick; isAnalog = true; }
    else if (touchMode.tilt) { steer = analog.tilt; isAnalog = true; }
  }
  let brake = k('KeyS', 'ArrowDown') || touch.brake ? 1 : 0;
  let throttle = k('KeyW', 'ArrowUp') || touch.gas || (touchMode.active && touchMode.autoGas && !brake) ? 1 : 0;
  let jump = k('Space') || touch.jump;
  let boost = k('ShiftLeft', 'ShiftRight') || touch.boost;
  let drift = k('KeyZ', 'KeyC', 'ControlLeft', 'KeyX') || touch.drift;
  // gamepad (optional)
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && pads[0];
  if (gp) {
    const ax = gp.axes[0] ?? 0;
    if (Math.abs(ax) > 0.12) { steer = ax; isAnalog = true; }
    if (gp.buttons[7]?.pressed || gp.buttons[0]?.pressed) throttle = Math.max(throttle, gp.buttons[7]?.value || 1);
    if (gp.buttons[6]?.pressed || gp.buttons[1]?.pressed) brake = 1;
    if (gp.buttons[2]?.pressed) jump = true;
    if (gp.buttons[5]?.pressed || gp.buttons[3]?.pressed) boost = true;
    if (gp.buttons[4]?.pressed) drift = true;
    const l = !!gp.buttons[14]?.pressed, r = !!gp.buttons[15]?.pressed;
    if (l && !padPrev.l) pulseL = true;
    if (r && !padPrev.r) pulseR = true;
    padPrev = { l, r };
  }
  steer = Math.max(-1, Math.min(1, steer));
  steerNow = isAnalog ? steer : rampSteer(steerNow, steer, dt);
  out.steer = steerNow;
  out.throttle = throttle; out.brake = brake; out.jump = jump; out.boost = boost; out.drift = drift;
  out.gravLeft = pulseL; out.gravRight = pulseR;
  pulseL = pulseR = false;
  return out;
}
export const clearPulses = () => { pulseL = pulseR = false; };
