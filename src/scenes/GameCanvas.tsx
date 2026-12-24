import { Suspense, useEffect, useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { qualityCfg } from '../game/core/quality';
import { useGame } from '../store/gameStore';
import { RaceWorld } from './RaceWorld';
import { MenuWorld } from './MenuWorld';
import { Effects } from './Effects';
import { RefreshMeter, vsyncStep } from '../game/core/pacing';

/** Manual frame driver: gives us an evenly paced FPS cap (30/60/unlimited) and stops rendering entirely when the tab/app is hidden. */
function Driver({ fps }: { fps: number }) {
  const advance = useThree((s) => s.advance);
  useEffect(() => {
    let raf = 0, n = 0;
    const meter = new RefreshMeter();
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      meter.push(t);
      if (++n >= vsyncStep(meter.hz, fps)) { n = 0; advance(t / 1000); }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fps, advance]);
  return null;
}

/**
 * Dynamic resolution: watches the real frame rate. If it stays well under the target, it lowers the
 * render resolution step by step (and finally switches post-processing off). It never raises it again
 * during a session, so there is no flip-flopping.
 */
function AutoPerf({ fps, baseDpr, onNoPost }: { fps: number; baseDpr: number; onNoPost: () => void }) {
  const setDpr = useThree((s) => s.setDpr);
  useEffect(() => {
    const target = fps > 0 ? fps : 60;
    let frames = 0, t0 = performance.now(), level = 0, raf = 0, warm = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) { frames = 0; t0 = t; return; }
      frames++;
      if (t - t0 >= 1500) {
        const cur = (frames * 1000) / (t - t0);
        frames = 0; t0 = t;
        if (warm < 2) { warm++; return; } // ignore the first seconds (shader compile, asset load)
        if (cur < target * 0.8 && level < 5) {
          level++;
          setDpr(Math.max(0.5, baseDpr * Math.pow(0.85, level)));
          if (level >= 2) onNoPost();
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fps, baseDpr, setDpr, onNoPost]);
  return null;
}

export function GameCanvas() {
  const [noPost, setNoPost] = useState(false);
  const screen = useGame((s) => s.screen);
  const raceKey = useGame((s) => s.raceKey);
  const q = useGame((s) => s.save.settings.quality);
  const rs = useGame((s) => s.save.settings.renderScale);
  const fps = useGame((s) => s.save.settings.fps);
  const cfg = useMemo(() => qualityCfg(q, rs), [q, rs]);
  return (
    <Canvas
      key={q + (cfg.antialias ? 'a' : 'n')}
      frameloop="never"
      dpr={cfg.dpr}
      flat
      gl={{ antialias: !cfg.post && cfg.antialias, alpha: false, powerPreference: 'high-performance', stencil: false }}
      camera={{ fov: 60, near: 0.3, far: 6000, position: [0, 3, 10] }}
      onCreated={({ gl, scene }) => { gl.setClearColor(new THREE.Color('#03030a')); scene.background = new THREE.Color('#03030a'); }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <Driver fps={fps} />
      <AutoPerf fps={fps} baseDpr={cfg.dpr} onNoPost={() => setNoPost(true)} />
      <Suspense fallback={null}>
        {screen === 'race' ? <RaceWorld key={raceKey} cfg={cfg} /> : <MenuWorld cfg={cfg} />}
      </Suspense>
      <Effects cfg={noPost ? { ...cfg, post: false } : cfg} />
    </Canvas>
  );
}
