import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Race } from '../game/core/race';
import { GhostData, GhostPose, ghostAt } from '../game/core/ghost';
import { mod } from '../game/core/math';
import { createRacer, updatePose } from '../game/physics/racerPhysics';
import { buildCar } from '../game/vehicles/carModel';
import { PAINTS, getCar } from '../game/vehicles/cars';

/** Time trial: your best run, replayed as a see-through vehicle. */
export function GhostLayer({ race, ghost, alpha }: { race: Race; ghost: GhostData; alpha: () => number }) {
  const { racer, model } = useMemo(() => {
    const car = getCar(ghost.carId), p = PAINTS[ghost.paint % PAINTS.length];
    const m = buildCar(car.design, p.primary, p.accent);
    m.setGhost();
    return { racer: createRacer(99, 'GHOST', false, car.id, car.base, p.primary, p.accent), model: m };
  }, [ghost]);
  useEffect(() => () => model.dispose(), [model]);
  const pose = useRef<GhostPose>({ dist: 0, x: 0, theta: 0, h: 0 });
  useFrame((_, dt) => {
    const t = race.time - (1 - alpha()) / 60;
    const on = race.phase !== 'countdown' && ghostAt(ghost, t, pose.current);
    model.group.visible = on && Math.abs(pose.current.dist - race.player.dist) > 5; // hide it when it would sit inside the player
    if (!on) return;
    const px = racer.x, r = racer;
    r.s = mod(pose.current.dist, race.track.length); r.x = pose.current.x; r.theta = pose.current.theta; r.h = pose.current.h;
    updatePose(race, r);
    model.group.position.copy(r.pos); model.group.quaternion.copy(r.quat);
    const vx = dt > 0 ? (r.x - px) / dt : 0;
    model.pivot.rotation.z += (Math.max(-0.5, Math.min(0.5, -vx * (model.bike ? 0.035 : 0.02))) - model.pivot.rotation.z) * Math.min(1, dt * 8);
    model.spin(dt, 60); model.setBoost(0.3);
  });
  return <primitive object={model.group} />;
}
