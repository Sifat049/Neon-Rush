import { PointerEvent, ReactNode, useRef, useState } from 'react';
import { touch, pulseGravity } from '../controls/input';
import { useGame } from '../store/gameStore';
import { NeonButton } from './primitives';

type Key = keyof typeof touch;
type Spec = { id: string; label: string; def: [number, number]; kind: 'hold' | 'tap'; key?: Key; dir?: 'left' | 'right'; w: number; h: number; fs: number; style?: React.CSSProperties };

/** Default centre of each button, in % of screen width / height. Players can move every button in Settings. */
export const BUTTONS: Spec[] = [
  { id: 'gl', label: '⟲', def: [8, 50], kind: 'tap', dir: 'left', w: 1, h: 0.75, fs: 0.4 },
  { id: 'gr', label: '⟳', def: [21, 50], kind: 'tap', dir: 'right', w: 1, h: 0.75, fs: 0.4 },
  { id: 'left', label: '◀', def: [8, 80], kind: 'hold', key: 'left', w: 1, h: 1, fs: 0.34 },
  { id: 'right', label: '▶', def: [21, 80], kind: 'hold', key: 'right', w: 1, h: 1, fs: 0.34 },
  { id: 'drift', label: 'DRIFT', def: [68, 50], kind: 'hold', key: 'drift', w: 1.25, h: 1, fs: 0.2 },
  { id: 'jump', label: 'JUMP', def: [80, 50], kind: 'hold', key: 'jump', w: 1.25, h: 1, fs: 0.2 },
  { id: 'boost', label: 'BOOST', def: [92, 50], kind: 'hold', key: 'boost', w: 1.25, h: 1, fs: 0.2, style: { borderColor: '#ff2bd6', color: '#ffd1f7' } },
  { id: 'brake', label: 'BRAKE', def: [74, 80], kind: 'hold', key: 'brake', w: 1.25, h: 1, fs: 0.2 },
  { id: 'gas', label: 'GAS', def: [90, 80], kind: 'hold', key: 'gas', w: 1.6, h: 1, fs: 0.2, style: { borderColor: '#b6ff3b', color: '#eaffb3' } },
];

const unit = (size: number) => `calc(${size} * min(17vh, 11vw))`; // base button size adapts to the screen
const BASE = 'flex touch-none select-none items-center justify-center rounded-2xl border-2 font-display font-black tracking-widest';

function pos(spec: Spec, layout: Record<string, [number, number]> | undefined, flip: boolean): [number, number] {
  const [x, y] = layout?.[spec.id] ?? spec.def;
  return [flip ? 100 - x : x, y];
}

function Btn({ spec, size, opacity, x, y }: { spec: Spec; size: number; opacity: number; x: number; y: number }) {
  const u = unit(size);
  const st: React.CSSProperties = { left: `${x}%`, top: `${y}%`, width: `calc(${u} * ${spec.w})`, height: `calc(${u} * ${spec.h})`, fontSize: `calc(${u} * ${spec.fs})`, transform: 'translate(-50%,-50%)', opacity, ...spec.style };
  if (spec.kind === 'tap') {
    return (
      <button onPointerDown={(e) => { e.preventDefault(); pulseGravity(spec.dir!); (e.currentTarget as HTMLElement).dataset.down = '1'; }} onPointerUp={(e) => delete (e.currentTarget as HTMLElement).dataset.down} onPointerLeave={(e) => delete (e.currentTarget as HTMLElement).dataset.down} onContextMenu={(e) => e.preventDefault()}
        className={`pointer-events-auto absolute ${BASE} border-violet-400/60 bg-violet-600/25 text-violet-100 data-[down]:scale-95 data-[down]:bg-violet-500/60`} style={st}>{spec.label}</button>
    );
  }
  const k = spec.key!;
  const on = (e: PointerEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); touch[k] = true; (e.currentTarget as HTMLElement).dataset.down = '1'; };
  const off = (e: PointerEvent) => { touch[k] = false; delete (e.currentTarget as HTMLElement).dataset.down; };
  return (
    <button onPointerDown={on} onPointerUp={off} onPointerCancel={off} onPointerLeave={off} onContextMenu={(e) => e.preventDefault()}
      className={`pointer-events-auto absolute ${BASE} border-cyan-300/50 bg-void-800/60 text-cyan-100 data-[down]:scale-95 data-[down]:bg-cyan-400/40`} style={st}>{spec.label}</button>
  );
}

export function TouchControls() {
  const { touchSize: size, touchLayout: layout, touchFlip: flip, touchOpacity: op } = useGame((s) => s.save.settings);
  return (
    <div className="pointer-events-none fixed inset-0">
      {BUTTONS.map((b) => { const [x, y] = pos(b, layout, !!flip); return <Btn key={b.id} spec={b} size={size} opacity={op ?? 1} x={x} y={y} />; })}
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
  const u = unit(s.touchSize);

  return (
    <div ref={root} className="pointer-events-auto fixed inset-0 z-[200] touch-none select-none bg-black/85" onPointerMove={move as unknown as React.PointerEventHandler} onPointerUp={() => { drag.current = null; setActive(''); }} onPointerCancel={() => { drag.current = null; setActive(''); }}>
      <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'linear-gradient(rgba(34,229,255,.25) 1px, transparent 1px), linear-gradient(90deg, rgba(34,229,255,.25) 1px, transparent 1px)', backgroundSize: '10% 10%' }} />
      <div className="pointer-events-none absolute inset-x-0 top-2 text-center font-display text-xs tracking-[0.25em] text-cyan-200">DRAG EACH BUTTON WHERE YOU WANT IT</div>
      {BUTTONS.map((b) => {
        const [x, y] = pos(b, layout, flip);
        return (
          <div key={b.id} onPointerDown={(e) => { e.preventDefault(); drag.current = { id: b.id }; setActive(b.id); }}
            className={`absolute ${BASE} cursor-grab ${active === b.id ? 'z-10 border-lime-300 bg-lime-300/20 text-lime-100' : 'border-cyan-300/70 bg-cyan-300/10 text-cyan-100'}`}
            style={{ left: `${x}%`, top: `${y}%`, width: `calc(${u} * ${b.w})`, height: `calc(${u} * ${b.h})`, fontSize: `calc(${u} * ${b.fs})`, transform: 'translate(-50%,-50%)', opacity: Math.max(0.6, s.touchOpacity ?? 1) }}>{b.label}</div>
        );
      })}
      <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-wrap justify-center gap-2" onPointerDown={(e) => e.stopPropagation()}>
        <NeonButton size="sm" variant="primary" onClick={save_}>Save</NeonButton>
        <NeonButton size="sm" onClick={() => setSettings({ touchFlip: !flip })}>↔ Flip left/right</NeonButton>
        <NeonButton size="sm" onClick={() => setLayout({})}>Reset positions</NeonButton>
        <NeonButton size="sm" variant="danger" onClick={onClose}>Cancel</NeonButton>
      </div>
    </div>
  );
}
