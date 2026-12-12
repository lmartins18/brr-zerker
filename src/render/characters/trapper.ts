// Trappers: long coats, beards and attitude. Fur comes from the Jacket slot (Fur coat).
// One builder; each crew member has their own face, hair and build.

import * as THREE from 'three';
import type { Skin } from '../../content/characters';
import { emptyRig, limb, lumpy, mat, part, sternEyes, type Built } from './parts';

export interface TrapperLook {
  tone: string; // skin
  hair: string;
  cut: 'buzz' | 'swept' | 'bun';
  beard: 'full' | 'goatee' | 'short';
  shades?: boolean;
  bulk: number; // 1 = average build
}

export const TRAPPERS = {
  flint: { tone: '#8a5a3c', hair: '#17110d', cut: 'buzz', beard: 'full', shades: true, bulk: 1.12 },
  pelt: { tone: '#c48d68', hair: '#2a1c12', cut: 'swept', beard: 'goatee', bulk: 1 },
  ridge: { tone: '#5c3a26', hair: '#100b08', cut: 'bun', beard: 'short', bulk: 0.94 },
} satisfies Record<string, TrapperLook>;

export function buildTrapper(s: Skin, look: TrapperLook): Built {
  const g = new THREE.Group();
  const rig = emptyRig();
  const coat = mat(s.body, { rough: 0.9 });
  const skin = mat(look.tone, { rough: 0.7 });
  const hair = mat(look.hair, { rough: 1, flat: true });
  const boots = mat(s.accent, { rough: 0.8 });
  const b = look.bulk;

  for (const side of [-1, 1]) {
    const leg = limb(g, rig.legs, side, [side * 0.19, 0.78, 0]);
    part(leg, new THREE.BoxGeometry(0.26, 0.22, 0.42), boots, { pos: [side * 0.19, 0.11, 0.05] });
    part(leg, new THREE.CapsuleGeometry(0.13, 0.36, 6, 10), mat('#2c313b'), { pos: [side * 0.19, 0.48, 0] });
    // Arms in coat sleeves, bare hands
    const arm = limb(g, rig.arms, side, [side * 0.5 * b, 1.48, 0.02]);
    part(arm, new THREE.CapsuleGeometry(0.15 * b, 0.52, 6, 12), coat, { pos: [side * 0.56 * b, 1.2, 0.02], rot: [0.1, 0, side * 0.2] });
    part(arm, new THREE.SphereGeometry(0.1, 12, 10), skin, { pos: [side * 0.65 * b, 0.75, 0.06] });
    part(g, new THREE.SphereGeometry(0.055, 8, 6), skin, { pos: [side * 0.24, 1.86, 0.01] });
  }

  // Long coat, flaring to the knees, shirt showing at the front
  part(g, new THREE.CylinderGeometry(0.42 * b, 0.62 * b, 1.15, 24), coat, { pos: [0, 1.02, 0] });
  part(g, new THREE.BoxGeometry(0.2, 0.7, 0.04), mat(s.belly), { pos: [0, 1.22, 0.46 * b + 0.01], rot: [-0.17, 0, 0] });
  // Turned-up cloth collar. Fur is a jacket option now, so it never fights a jacket for space.
  part(g, new THREE.CylinderGeometry(0.3 * b, 0.42 * b, 0.16, 20, 1, true), mat(s.body, { rough: 0.9, double: true }), {
    pos: [0, 1.66, 0.01],
  });

  // Head
  part(g, new THREE.SphereGeometry(0.25, 24, 18), skin, { pos: [0, 1.86, 0.03], scale: [0.95, 1.06, 1] });
  part(g, new THREE.SphereGeometry(0.05, 10, 8), skin, { pos: [0, 1.84, 0.27], scale: [1, 1.1, 1] });
  sternEyes(g, { y: 1.9, z: 0.24, spread: 0.09, r: 0.028, eye: '#0c0a09', brow: look.hair });
  if (look.shades) {
    part(g, new THREE.BoxGeometry(0.4, 0.075, 0.04), mat('#0b0b0d', { rough: 0.15, metal: 0.5 }), { pos: [0, 1.9, 0.265] });
  }
  hairCut(g, look, hair);
  beard(g, look, hair);

  return {
    root: g,
    head: { pos: [0, 2.12, 0.03], w: 0.56 },
    neck: { pos: [0, 1.4, 0.18], w: 0.8 * b },
    rig,
    feet: { pos: [0.19, 0, 0.05], w: 0.28 },
    torso: {
      profile: [[0.86, 0.6 * b], [1.48, 0.5 * b]],
      sleeve: { pos: [0.56 * b, 1.2, 0.02], rot: [0.1, 0, 0.2], r: 0.15 * b, len: 0.52 },
    },
  };
}

function hairCut(g: THREE.Group, look: TrapperLook, hair: THREE.Material) {
  part(g, new THREE.SphereGeometry(0.262, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.1), hair, {
    pos: [0, 1.88, 0.01],
    rot: [-0.2, 0, 0],
  });
  if (look.cut === 'swept') part(g, lumpy(0.13, 1, 0.2, 61), hair, { pos: [0, 2.1, 0.12], scale: [1.4, 0.6, 1] });
  if (look.cut === 'bun') part(g, lumpy(0.1, 1, 0.15, 62), hair, { pos: [0, 2.04, -0.22] });
}

function beard(g: THREE.Group, look: TrapperLook, hair: THREE.Material) {
  if (look.beard === 'full') part(g, lumpy(0.2, 1, 0.18, 71), hair, { pos: [0, 1.72, 0.12], scale: [1.15, 0.95, 0.85] });
  if (look.beard === 'short') part(g, lumpy(0.18, 1, 0.08, 72), hair, { pos: [0, 1.74, 0.1], scale: [1.1, 0.6, 0.85] });
  if (look.beard === 'goatee') part(g, lumpy(0.07, 1, 0.2, 73), hair, { pos: [0, 1.68, 0.22], scale: [1, 1.4, 0.8] });
}
