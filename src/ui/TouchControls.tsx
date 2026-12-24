import { PointerEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { analog, pulseGravity, startTilt, stopTilt, touch, touchMode } from '../controls/input';
import { buzz } from '../game/haptics';
import { useGame } from '../store/gameStore';
import type { Settings } from '../store/saveData';
import { NeonButton } from './primitives';

type Key = keyof typeof touch;
/** `def` = default centre in % of the screen. `auto` = default centre when AUTO GAS is on (BOOST moves to the thumb). */
type Spec = { id: string; label: string; def: [number, number]; auto?: [number, number]; kind: 'hold' | 'tap' | 'stick'; key?: Key; dir?: 'left' | 'right'; w: number; h: number; autoW?: number; fs: number; style?: React.CSSProperties };

/** Players can move every button in Settings. */
export const BUTTONS: Spec[] = [
  { id: 'gl', label: '⟲', def: [8, 50], kind: 'tap', dir: 'left', w: 1, h: 0.75, fs: 0.4 },
  { id: 'gr', label: '⟳', def: [21, 50], kind: 'tap', dir: 'right', w: 1, h: 0.75, fs: 0.4 },
  { id: 'left', label: '◀', def: [8, 80], kind: 'hold', key: 'left', w: 1, h: 1, fs: 0.34 },
  { id: 'right', label: '▶', def: [21, 80], kind: 'hold', key: 'right', w: 1, h: 1, fs: 0.34 },
  { id: 'stick', label: '◀  STEER  ▶', def: [16, 80], kind: 'stick', w: 3, h: 1.1, fs: 0.16 },
  { id: 'drift', label: 'DRIFT', def: [68, 50], auto: [78, 52], kind: 'hold', key: 'drift', w: 1.25, h: 1, fs: 0.2 },
  { id: 'jump', label: 'JUMP', def: [80, 50], auto: [92, 52], kind: 'hold', key: 'jump', w: 1.25, h: 1, fs: 0.2 },
  { id: 'boost', label: 'BOOST', def: [92, 50], auto: [90, 80], kind: 'hold', key: 'boost', w: 1.25, autoW: 1.6, h: 1, fs: 0.2, style: { borderColor: '#ff2bd6', color: '#ffd1f7' } },
  { id: 'brake', label: 'BRAKE', def: [74, 80], auto: [74, 80], kind: 'hold', key: 'brake', w: 1.25, h: 1, fs: 0.2 },
  { id: 'gas', label: 'GAS', def: [90, 80], kind: 'hold', key: 'gas', w: 1.6, h: 1, fs: 0.2, style: { borderColor: '#b6ff3b', color: '#eaffb3' } },
];
/** Which buttons exist for these settings. */
export function visibleButtons(s: Pick<Settings, 'steerMode' | 'autoGas'>) {
  return BUTTONS.filter((b) => {
    if (b.id === 'left' || b.id === 'right') return s.steerMode === 'buttons';
    if (b.id === 'stick') return s.steerMode === 'stick';
    if (b.id === 'gas') return !s.autoGas;
    return true;
  });
}

const unit = (size: number) => `calc(${size} * min(17vh, 11vw))`; // base button size adapts to the screen
const BASE = 'flex touch-none select-none items-center justify-center rounded-2xl border-2 font-display font-black tracking-widest';

function pos(spec: Spec, layout: Record<string, [number, number]> | undefined, flip: boolean, auto: boolean): [number, number] {
  const [x, y] = layout?.[spec.id] ?? (auto && spec.auto ? spec.auto : spec.def);
  return [flip ? 100 - x : x, y];
}
const boxStyle = (spec: Spec, size: number, opacity: number, x: number, y: number, auto: boolean): React.CSSProperties => {
  const u = unit(size);
  return { left: `${x}%`, top: `${y}%`, width: `calc(${u} * ${auto && spec.autoW ? spec.autoW : spec.w})`, height: `calc(${u} * ${spec.h})`, fontSize: `calc(${u} * ${spec.fs})`, transform: 'translate(-50%,-50%)', opacity, ...spec.style };
};

function Btn({ spec, st }: { spec: Spec; st: React.CSSProperties }) {
  if (spec.kind === 'tap') {
    return (
      <button onPointerDown={(e) => { e.preventDefault(); buzz(12); pulseGravity(spec.dir!); (e.currentTarget as HTMLElement).dataset.down = '1'; }} onPointerUp={(e) => delete (e.currentTarget as HTMLElement).dataset.down} onPointerLeave={(e) => delete (e.currentTarget as HTMLElement).dataset.down} onContextMenu={(e) => e.preventDefault()}
        className={`pointer-events-auto absolute ${BASE} border-violet-400/60 bg-violet-600/25 text-violet-100 data-[down]:bg-violet-500/60`} style={st}>{spec.label}</button>
    );
  }
  const k = spec.key!;
  const on = (e: PointerEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); touch[k] = true; (e.currentTarget as HTMLElement).dataset.down = '1'; };
  const off = (e: PointerEvent) => { touch[k] = false; delete (e.currentTarget as HTMLElement).dataset.down; };
  return (
    <button onPointerDown={on} onPointerUp={off} onPointerCancel={off} onLostPointerCapture={off} onContextMenu={(e) => e.preventDefault()}
      className={`pointer-events-auto absolute ${BASE} border-cyan-300/50 bg-void-800/60 text-cyan-100 data-[down]:bg-cyan-400/40`} style={st}>{spec.label}</button>
  );
}

/** Slide the thumb left/right: the further from the middle, the more you steer. */
function Stick({ spec, st }: { spec: Spec; st: React.CSSProperties }) {
  const knob = useRef<HTMLDivElement>(null);
  const set = (v: number, half: number) => { analog.stick = v; if (knob.current) knob.current.style.transform = `translate(calc(-50% + ${v * half}px), -50%)`; };
  const move = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    if (!el.dataset.down) return;
    const r = el.getBoundingClientRect(), half = r.width * 0.36;
    const v = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / half));
    set(Math.abs(v) < 0.08 ? 0 : v, half);
  };
  const off = (e: PointerEvent) => { delete (e.currentTarget as HTMLElement).dataset.down; set(0, 0); };
  useEffect(() => () => { analog.stick = 0; }, []);
  return (
    <div onPointerDown={(e) => { e.preventDefault(); const el = e.currentTarget as HTMLElement; el.setPointerCapture?.(e.pointerId); el.dataset.down = '1'; move(e); }} onPointerMove={move} onPointerUp={off} onPointerCancel={off} onLostPointerCapture={off} onContextMenu={(e) => e.preventDefault()}
      className={`pointer-events-auto absolute ${BASE} !rounded-full border-cyan-300/50 bg-void-800/60 text-cyan-100/50`} style={st}>
      {spec.label}
      <div ref={knob} className="pointer-events-none absolute left-1/2 top-1/2 aspect-square h-[82%] rounded-full border-2 border-cyan-200 bg-cyan-400/40" style={{ transform: 'translate(-50%,-50%)' }} />
    </div>
  );
}

export function TouchControls() {
  const s = useGame((g) => g.save.settings);
  const { touchSize: size, touchLayout: layout, touchFlip: flip, touchOpacity: op, steerMode, autoGas, tiltSens, tiltInvert } = s;
  useEffect(() => {
    touchMode.active = true; touchMode.autoGas = autoGas; touchMode.tilt = steerMode === 'tilt';
    if (steerMode === 'tilt') void startTilt(tiltSens, tiltInvert);
    return () => {
      touchMode.active = false; stopTilt(); analog.stick = 0;
      for (const k of Object.keys(touch) as Key[]) touch[k] = false; // nothing stays pressed when the overlay goes away
    };
  }, [autoGas, steerMode, tiltSens, tiltInvert]);
  return (
    <div className="pointer-events-none fixed inset-0">
      {visibleButtons(s).map((b) => {
        const [x, y] = pos(b, layout, !!flip, autoGas);
        const st = boxStyle(b, size, op ?? 1, x, y, autoGas);
        return b.kind === 'stick' ? <Stick key={b.id} spec={b} st={st} /> : <Btn key={b.id} spec={b} st={st} />;
      })}
    </div>
  );
}

/** Full-screen editor: drag every button where you want it. */
export function TouchEditor({ onClose }: { onClose: () => void }): ReactNode {
  const { save, setSettings } = useGame();
  const s = save.settings;
  const flip = !!s.touchFlip;
  const [layout, setLayout] = useState<Record<string, [number, number]>>(s.touchLayout ?? {});
  const drag = useRef<{ id: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState('');

  const move = (e: PointerEvent) => {
    if (!drag.current || !root.current) return;
    const r = root.current.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.height) * 100;
    x = Math.max(4, Math.min(96, x)); y = Math.max(6, Math.min(94, y));
    const id = drag.current.id;
    const store: [number, number] = [flip ? 100 - x : x, y]; // saved un-flipped
    setLayout((l) => ({ ...l, [id]: store }));
  };
  const save_ = () => { setSettings({ touchLayout: layout }); onClose(); };

  return (
    <div ref={root} className="pointer-events-auto fixed inset-0 z-[200] touch-none select-none bg-black/85" onPointerMove={move as unknown as React.PointerEventHandler} onPointerUp={() => { drag.current = null; setActive(''); }} onPointerCancel={() => { drag.current = null; setActive(''); }}>
      <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'linear-gradient(rgba(34,229,255,.25) 1px, transparent 1px), linear-gradient(90deg, rgba(34,229,255,.25) 1px, transparent 1px)', backgroundSize: '10% 10%' }} />
      <div className="pointer-events-none absolute inset-x-0 top-2 text-center font-display text-xs tracking-[0.25em] text-cyan-200">DRAG EACH BUTTON WHERE YOU WANT IT</div>
      {visibleButtons(s).map((b) => {
        const [x, y] = pos(b, layout, flip, s.autoGas);
        return (
          <div key={b.id} onPointerDown={(e) => { e.preventDefault(); drag.current = { id: b.id }; setActive(b.id); }}
            className={`absolute ${BASE} cursor-grab ${active === b.id ? 'z-10 border-lime-300 bg-lime-300/20 text-lime-100' : 'border-cyan-300/70 bg-cyan-300/10 text-cyan-100'}`}
            style={{ ...boxStyle(b, s.touchSize, Math.max(0.6, s.touchOpacity ?? 1), x, y, s.autoGas), borderColor: undefined, color: undefined }}>{b.label}</div>
        );
      })}
      <div className="absolute left-1/2 top-[22%] flex -translate-x-1/2 -translate-y-1/2 flex-wrap justify-center gap-2" onPointerDown={(e) => e.stopPropagation()}>
        <NeonButton size="sm" variant="primary" onClick={save_}>Save</NeonButton>
        <NeonButton size="sm" onClick={() => setSettings({ touchFlip: !flip })}>↔ Flip left/right</NeonButton>
        <NeonButton size="sm" onClick={() => setLayout({})}>Reset positions</NeonButton>
        <NeonButton size="sm" variant="danger" onClick={onClose}>Cancel</NeonButton>
      </div>
    </div>
  );
}
