// Snowman: a packed-snow brute. Chiselled snow, ice shards.

import * as THREE from 'three';
import type { Skin } from '../../content/characters';
import { emptyRig, limb, lumpy, mat, part, type Built } from './parts';

const WOOD = '#4e3220';

/** No legs: the snowman waddles on its bottom ball, and only the branch arms swing. */
export function buildSnowman(s: Skin): Built {
  const g = new THREE.Group();
  const rig = emptyRig();
  const snow = mat(s.body, { rough: 0.95, flat: true });
  const coal = mat(s.belly, { rough: 0.7, flat: true });
  const ice = mat('#bfe3f7', { rough: 0.2, metal: 0.1 });

  part(g, lumpy(0.6, 2, 0.05, 1), snow, { pos: [0, 0.58, 0], scale: [1, 0.92, 1] });
  part(g, lumpy(0.47, 2, 0.05, 2), snow, { pos: [0, 1.3, 0] });
  part(g, lumpy(0.32, 2, 0.05, 3), snow, { pos: [0, 1.88, 0.02] });

  // Coal face: eyes, heavy brows, frown
  for (const side of [-1, 1]) {
    part(g, lumpy(0.055, 0, 0.2, 4 + side), coal, { pos: [side * 0.11, 1.93, 0.3] });
    part(g, lumpy(0.05, 0, 0.2, 6 + side), coal, { pos: [side * 0.11, 2.02, 0.28], rot: [0, 0, side * 0.4], scale: [2.2, 0.7, 0.9] });
  }
  for (let i = -2; i <= 2; i++) {
    part(g, lumpy(0.025, 0, 0.2, 10 + i), coal, { pos: [i * 0.055, 1.74 + Math.abs(i) * -0.018, 0.3 - Math.abs(i) * 0.02] });
  }
  part(g, new THREE.ConeGeometry(0.065, 0.42, 8), mat(s.accent), { pos: [0, 1.86, 0.5], rot: [Math.PI / 2 + 0.1, 0, 0] });

  for (const [y, z] of [[1.42, 0.45], [1.2, 0.46], [0.78, 0.57], [0.52, 0.6]] as const) {
    part(g, lumpy(0.045, 0, 0.25, y * 10), coal, { pos: [0, y, z] });
  }

  // Thick branch arms with twigs
  const wood = mat(WOOD, { flat: true });
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.42, 1.38, 0.05);
    arm.rotation.z = side * -0.9;
    limb(g, rig.arms, side, [side * 0.42, 1.38, 0.05]).add(arm);
    part(arm, new THREE.CylinderGeometry(0.035, 0.065, 0.8, 6), wood, { pos: [0, 0.4, 0] });
    part(arm, new THREE.CylinderGeometry(0.015, 0.03, 0.25, 5), wood, { pos: [side * -0.07, 0.62, 0], rot: [0, 0, side * 0.7] });
    part(arm, new THREE.CylinderGeometry(0.015, 0.03, 0.22, 5), wood, { pos: [side * 0.06, 0.78, 0], rot: [0, 0, side * -0.6] });
  }

  // Ice shards jutting from the back and shoulders
  const shards: [number, number, number, number, number][] = [
    [-0.32, 1.62, -0.22, -0.5, 0.5],
    [0.3, 1.6, -0.24, -0.5, -0.5],
    [0, 1.55, -0.38, -0.8, 0],
    [-0.15, 1.3, -0.44, -1.1, 0.2],
    [0.18, 1.25, -0.44, -1.1, -0.2],
  ];
  for (const [x, y, z, rx, rz] of shards) {
    part(g, new THREE.ConeGeometry(0.07, 0.42, 5), ice, { pos: [x, y, z], rot: [rx, 0, rz] });
  }

  return {
    root: g,
    head: { pos: [0, 2.16, 0.02], w: 0.62 },
    neck: { pos: [0, 1.62, 0.04], w: 0.9 },
    rig,
    feet: { pos: [0.24, 0, 0.26], w: 0.24 },
    torso: { profile: [[0.98, 0.43], [1.3, 0.48], [1.54, 0.44]] },
  };
}
