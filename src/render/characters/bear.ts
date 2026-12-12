// Polar Bear: a hulking warrior. Ice pauldron, scar.

import * as THREE from 'three';
import type { Skin } from '../../content/characters';
import { emptyRig, limb, lumpy, mat, part, sternEyes, type Built } from './parts';

export function buildBear(s: Skin): Built {
  const g = new THREE.Group();
  const rig = emptyRig();
  const body = mat(s.body, { rough: 0.95 });
  const belly = mat(s.belly, { rough: 0.95 });
  const ice = mat('#cfe9f7', { rough: 0.25, metal: 0.1 });

  for (const side of [-1, 1]) {
    const leg = limb(g, rig.legs, side, [side * 0.3, 0.62, 0]);
    part(leg, new THREE.CapsuleGeometry(0.21, 0.25, 6, 12), body, { pos: [side * 0.3, 0.34, 0] });
    part(leg, new THREE.SphereGeometry(0.21, 12, 10), body, { pos: [side * 0.3, 0.1, 0.1], scale: [1, 0.55, 1.35] });
    // Big arms and fists
    const arm = limb(g, rig.arms, side, [side * 0.68, 1.42, 0.02]);
    part(arm, new THREE.CapsuleGeometry(0.2, 0.5, 6, 12), body, { pos: [side * 0.8, 1.02, 0.06], rot: [0.15, 0, side * 0.28] });
    part(arm, new THREE.SphereGeometry(0.23, 14, 10), body, { pos: [side * 0.92, 0.6, 0.14] });
    // Ears
    part(g, new THREE.SphereGeometry(0.11, 10, 8), body, { pos: [side * 0.26, 2.1, 0.06] });
    part(g, new THREE.SphereGeometry(0.06, 8, 6), belly, { pos: [side * 0.26, 2.1, 0.14] });
  }

  part(g, new THREE.SphereGeometry(0.7, 28, 20), body, { pos: [0, 1.05, 0], scale: [1, 1.05, 0.85] });
  part(g, new THREE.SphereGeometry(0.52, 24, 16), belly, { pos: [0, 0.98, 0.25], scale: [1, 1.05, 0.7] });
  part(g, new THREE.TorusGeometry(0.64, 0.06, 8, 32), mat(s.accent), { pos: [0, 0.72, 0.02], rot: [Math.PI / 2, 0, 0], scale: [1, 0.86, 1] });

  // Head, low-slung and forward
  part(g, new THREE.SphereGeometry(0.36, 24, 18), body, { pos: [0, 1.86, 0.14], scale: [1, 0.92, 0.95] });
  part(g, new THREE.SphereGeometry(0.17, 16, 12), belly, { pos: [0, 1.78, 0.43], scale: [1.05, 0.8, 1.1] });
  part(g, new THREE.SphereGeometry(0.07, 10, 8), mat('#151515', { rough: 0.3 }), { pos: [0, 1.84, 0.61], scale: [1.2, 0.8, 1] });
  sternEyes(g, { y: 1.95, z: 0.43, spread: 0.14, r: 0.042, eye: '#111', brow: s.accent });
  part(g, new THREE.BoxGeometry(0.03, 0.24, 0.02), mat('#b8807a'), { pos: [0.14, 1.95, 0.46], rot: [0, 0, 0.45] });

  // Ice pauldron with spikes on the left shoulder
  part(g, lumpy(0.3, 1, 0.12, 7), mat('#cfe9f7', { rough: 0.25, flat: true }), {
    pos: [-0.66, 1.58, 0],
    rot: [0, 0, 0.45],
    scale: [1, 0.5, 1],
  });
  for (const [x, y, rz] of [[-0.78, 1.78, 0.6], [-0.6, 1.82, 0.2], [-0.9, 1.66, 1.0]] as const) {
    part(g, new THREE.ConeGeometry(0.06, 0.3, 6), ice, { pos: [x, y, 0], rot: [0, 0, rz] });
  }

  return {
    root: g,
    head: { pos: [0, 2.16, 0.12], w: 0.68 },
    neck: { pos: [0, 1.56, 0.1], w: 1.2 },
    rig,
    feet: { pos: [0.3, 0, 0.1], w: 0.42 },
    torso: {
      profile: [[0.55, 0.55], [1.05, 0.7], [1.52, 0.54]],
      z: 0.02,
      depth: 1,
      sleeve: { pos: [0.8, 1.02, 0.06], rot: [0.15, 0, 0.28], r: 0.2, len: 0.5 },
    },
  };
}
