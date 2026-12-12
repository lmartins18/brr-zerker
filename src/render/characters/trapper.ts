// Trappers: long coats, beards and attitude. Fur comes from the Jacket slot (Fur coat).
// One builder; each crew member has their own face, hair and build.
// Human proportions (about 6.5 heads tall, stylized): broad shoulders, tapered waist, jointed arms, legs in jeans.

import * as THREE from 'three';
import type { Skin } from '../../content/characters';
import { emptyRig, limb, lumpy, mat, part, sternEyes, type Built, type V3 } from './parts';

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

const JEANS = '#2c313b';
/** Front-to-back squash of the torso: people are wider than they are deep. */
const FLAT = 0.74;
/** Centre of the head and its radius. */
const HEAD: V3 = [0, 1.9, 0.03];
const HEAD_R = 0.2;

/** Where the right hand (-x) ends up, for holding weapons (see playerView gripFor). */
export const trapperHand = (bulk: number): V3 => [-0.53 * bulk, 0.88, 0.05];

export function buildTrapper(s: Skin, look: TrapperLook): Built {
  const g = new THREE.Group();
  const rig = emptyRig();
  const coat = mat(s.body, { rough: 0.9 });
  const skin = mat(look.tone, { rough: 0.7 });
  const hair = mat(look.hair, { rough: 1, flat: true });
  const boots = mat(s.accent, { rough: 0.8 });
  const jeans = mat(JEANS, { rough: 0.95 });
  const b = look.bulk;

  for (const side of [-1, 1]) {
    // Legs: thigh, shin, boot with a rounded toe. The coat covers the top of the thigh.
    const leg = limb(g, rig.legs, side, [side * 0.15 * b, 0.95, 0]);
    part(leg, new THREE.CapsuleGeometry(0.125 * b, 0.26, 6, 12), jeans, { pos: [side * 0.15 * b, 0.72, 0] });
    part(leg, new THREE.CapsuleGeometry(0.09 * b, 0.3, 6, 12), jeans, { pos: [side * 0.15 * b, 0.36, 0.01] });
    part(leg, new THREE.BoxGeometry(0.2 * b, 0.14, 0.3), boots, { pos: [side * 0.15 * b, 0.07, 0.05] });
    part(leg, new THREE.SphereGeometry(0.1 * b, 12, 8), boots, { pos: [side * 0.15 * b, 0.08, 0.18], scale: [1, 0.7, 0.9] });

    // Arms: shoulder, upper arm, forearm in the coat sleeve, then a bare hand with a thumb.
    const sx = side * 0.38 * b;
    part(g, new THREE.SphereGeometry(0.115 * b, 14, 10), coat, { pos: [sx, 1.54, 0], scale: [1, 0.85, FLAT * 1.1] });
    const arm = limb(g, rig.arms, side, [sx, 1.55, 0]);
    part(arm, new THREE.CapsuleGeometry(0.1 * b, 0.24, 6, 12), coat, { pos: [side * 0.44 * b, 1.33, 0], rot: [0, 0, side * 0.16] });
    part(arm, new THREE.CapsuleGeometry(0.085 * b, 0.24, 6, 12), coat, {
      pos: [side * 0.5 * b, 1.06, 0.03],
      rot: [-0.12, 0, side * 0.1],
    });
    const [hx, hy, hz] = trapperHand(b);
    part(arm, new THREE.SphereGeometry(0.07, 12, 10), skin, { pos: [-side * hx, hy, hz], scale: [0.8, 1.15, 0.6] });
    part(arm, new THREE.CapsuleGeometry(0.022, 0.05, 4, 6), skin, {
      pos: [-side * hx - side * 0.04, hy + 0.02, hz + 0.04],
      rot: [0.5, 0, side * 0.5],
    });
  }

  // Coat: hem, hips, waist, chest and shoulders. Shirt shows down the open front.
  const profile: [number, number][] = [
    [0.4, 0.6],
    [0.33, 0.95],
    [0.31, 1.15],
    [0.36, 1.4],
    [0.35, 1.56],
    [0.16, 1.68],
  ];
  const points = profile.map(([r, y]) => new THREE.Vector2(r * b, y));
  part(g, new THREE.LatheGeometry(points, 24), mat(s.body, { rough: 0.9, double: true }), { scale: [1, 1, FLAT] });
  part(g, new THREE.BoxGeometry(0.16 * b, 0.5, 0.03), mat(s.belly), {
    pos: [0, 1.33, 0.36 * b * FLAT + 0.005],
    rot: [-0.06, 0, 0],
  });
  // Turned-up cloth collar
  part(g, new THREE.CylinderGeometry(0.15, 0.2 * b, 0.1, 18, 1, true), mat(s.body, { rough: 0.9, double: true }), {
    pos: [0, 1.7, 0],
    scale: [1, 1, 0.9],
  });

  // Neck and head: cranium, a strong jaw, nose and ears
  part(g, new THREE.CylinderGeometry(0.075 * b, 0.085 * b, 0.16, 12), skin, { pos: [0, 1.72, 0.02] });
  part(g, new THREE.SphereGeometry(HEAD_R, 24, 18), skin, { pos: HEAD, scale: [0.9, 1.05, 1] });
  part(g, new THREE.SphereGeometry(0.15, 18, 12), skin, { pos: [0, HEAD[1] - 0.1, HEAD[2] + 0.04], scale: [1, 0.85, 1] });
  part(g, new THREE.SphereGeometry(0.035, 10, 8), skin, { pos: [0, HEAD[1] - 0.02, HEAD[2] + 0.19], scale: [0.9, 1.2, 1] });
  for (const side of [-1, 1]) {
    part(g, new THREE.SphereGeometry(0.042, 8, 6), skin, { pos: [side * 0.18, HEAD[1], HEAD[2] - 0.01], scale: [0.6, 1, 0.9] });
  }
  sternEyes(g, { y: HEAD[1] + 0.03, z: HEAD[2] + 0.165, spread: 0.07, r: 0.022, eye: '#0c0a09', brow: look.hair });
  if (look.shades) {
    part(g, new THREE.BoxGeometry(0.3, 0.06, 0.03), mat('#0b0b0d', { rough: 0.15, metal: 0.5 }), {
      pos: [0, HEAD[1] + 0.03, HEAD[2] + 0.19],
    });
  }
  hairCut(g, look, hair);
  beard(g, look, hair);

  return {
    root: g,
    head: { pos: [0, HEAD[1] + HEAD_R * 1.02, HEAD[2]], w: 0.44 },
    neck: { pos: [0, 1.66, 0.06], w: 0.5 * b },
    rig,
    feet: { pos: [0.15 * b, 0, 0.05], w: 0.22 * b },
    torso: {
      profile: [
        [0.95, 0.34 * b],
        [1.15, 0.32 * b],
        [1.4, 0.37 * b],
        [1.58, 0.33 * b],
      ],
      depth: FLAT,
      sleeve: { pos: [0.46 * b, 1.22, 0.02], rot: [-0.05, 0, 0.15], r: 0.1 * b, len: 0.46 },
    },
  };
}

function hairCut(g: THREE.Group, look: TrapperLook, hair: THREE.Material) {
  const [, y, z] = HEAD;
  part(g, new THREE.SphereGeometry(HEAD_R * 1.04, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.1), hair, {
    pos: [0, y + 0.01, z - 0.01],
    rot: [-0.2, 0, 0],
    scale: [0.92, 1.05, 1],
  });
  if (look.cut === 'swept') part(g, lumpy(0.1, 1, 0.2, 61), hair, { pos: [0, y + 0.19, z + 0.08], scale: [1.4, 0.6, 1] });
  if (look.cut === 'bun') part(g, lumpy(0.08, 1, 0.15, 62), hair, { pos: [0, y + 0.14, z - 0.19] });
}

function beard(g: THREE.Group, look: TrapperLook, hair: THREE.Material) {
  const [, y, z] = HEAD;
  if (look.beard === 'full') part(g, lumpy(0.16, 1, 0.18, 71), hair, { pos: [0, y - 0.15, z + 0.08], scale: [1.1, 0.95, 0.85] });
  if (look.beard === 'short') part(g, lumpy(0.15, 1, 0.08, 72), hair, { pos: [0, y - 0.13, z + 0.07], scale: [1.08, 0.6, 0.85] });
  if (look.beard === 'goatee') part(g, lumpy(0.055, 1, 0.2, 73), hair, { pos: [0, y - 0.2, z + 0.16], scale: [1, 1.4, 0.8] });
}
