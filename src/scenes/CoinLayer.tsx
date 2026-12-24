import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Race } from '../game/core/race';
import { wrapDelta } from '../game/physics/racerPhysics';
import { frameAt, makeFrame } from '../game/tracks/trackBuilder';
import { surfacePose } from '../game/tracks/trackData';
import { HALF_PI } from '../game/core/math';

const _q = new THREE.Quaternion(), _spin = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/** All coins in one draw call; only the ones near the player are animated. */
export function CoinLayer({ race }: { race: Race }) {
  const data = useMemo(() => {
    const geo = new THREE.CylinderGeometry(0.62, 0.62, 0.16, 6);
    geo.rotateX(HALF_PI);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc93b').multiplyScalar(1.25), toneMapped: false, fog: false });
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, race.coins.length));
    mesh.count = race.coins.length;
    mesh.frustumCulled = false;
    const F = makeFrame(), n = new THREE.Vector3(), l = new THREE.Vector3(), z = new THREE.Vector3(), c = new THREE.Color();
    const pose = race.coins.map((co, i) => {
      const pos = new THREE.Vector3();
      frameAt(race.track.samples, co.s, F);
      surfacePose(F, race.track.W, co.surface * HALF_PI, co.x, 1.15, pos, n, l);
      const q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(l, n, z.crossVectors(l, n)));
      mesh.setMatrixAt(i, _m.compose(pos, q, _s.setScalar(1)));
      mesh.setColorAt(i, c.setScalar(i % 2 ? 1 : 0.86));
      return { pos, q };
    });
    return { geo, mat, mesh, pose, shown: new Float32Array(race.coins.length).fill(1) };
  }, [race]);
  useEffect(() => () => { data.geo.dispose(); data.mat.dispose(); data.mesh.dispose(); }, [data]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime, L = race.track.length, ps = race.player.s;
    let dirty = false;
    for (let i = 0; i < race.coins.length; i++) {
      const want = race.taken[i] ? 0 : 1;
      const d = wrapDelta(race.coins[i].s - ps, L);
      const near = d > -12 && d < 190;
      if (!near && data.shown[i] === want) continue;
      // collected coins shrink away and hop up, new ones simply appear
      data.shown[i] = want ? 1 : Math.max(0, data.shown[i] - Math.min(dt, 0.05) * 7);
      if (!near && !want) data.shown[i] = 0;
      const k = data.shown[i], po = data.pose[i];
      _spin.setFromAxisAngle(UP, t * 3.2 + i * 0.5);
      _q.copy(po.q).multiply(_spin);
      _p.set(0, (1 - k) * 1.6, 0).applyQuaternion(po.q).add(po.pos);
      data.mesh.setMatrixAt(i, _m.compose(_p, _q, _s.setScalar(k)));
      dirty = true;
    }
    if (dirty) data.mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={data.mesh} />;
}
