// Low-poly models for everything that spawns on the map. Centred on the origin, about 0.6 m across.
// Weapons point down -z (the way a player faces), so they can be reused as held weapons.

import * as THREE from 'three';
import type { PickupKind } from '../content/pickups';
import { lumpy, mat, part } from './characters/parts';

const glows = new Map<string, THREE.MeshBasicMaterial>();
/** Unlit colour that reads as glowing. Shared like `mat`. */
export function glow(color: string, opacity = 1): THREE.MeshBasicMaterial {
  const key = `${color}|${opacity}`;
  let m = glows.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    glows.set(key, m);
  }
  return m;
}

const X90: [number, number, number] = [Math.PI / 2, 0, 0];
const STEEL = () => mat('#5b6670', { metal: 0.6, rough: 0.4 });
const DARK = () => mat('#2b2f36', { metal: 0.3, rough: 0.6 });
const WOOD = () => mat('#6b4428', { rough: 0.9 });
const ICE = () => mat('#bfe6fb', { rough: 0.15, metal: 0.1, flat: true });
const SNOW = () => mat('#f4f8fb', { rough: 1, flat: true });

type Builder = (g: THREE.Group) => void;

const BUILDERS: Record<PickupKind, Builder> = {
  slushgun(g) {
    // Stubby pump-action blaster with a fat slush hopper
    part(g, new THREE.BoxGeometry(0.16, 0.18, 0.5), DARK(), { pos: [0, 0, 0] });
    part(g, new THREE.CylinderGeometry(0.07, 0.09, 0.42, 10), STEEL(), { pos: [0, 0.03, -0.4], rot: X90 });
    part(g, new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), WOOD(), { pos: [0, -0.07, -0.33], rot: X90 });
    part(g, new THREE.BoxGeometry(0.12, 0.14, 0.28), WOOD(), { pos: [0, -0.04, 0.36], rot: [0.2, 0, 0] });
    part(g, new THREE.BoxGeometry(0.07, 0.16, 0.08), WOOD(), { pos: [0, -0.15, 0.1], rot: [-0.3, 0, 0] });
    part(g, lumpy(0.11, 1, 0.15, 301), mat('#8fd0ef', { rough: 0.3, flat: true }), { pos: [0, 0.16, -0.02] });
  },
  flurry(g) {
    // Six-barrel snowball gatling fed from a drum
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.55, 6), STEEL(), {
        pos: [Math.cos(a) * 0.07, Math.sin(a) * 0.07, -0.3],
        rot: X90,
      });
    }
    part(g, new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12), DARK(), { pos: [0, 0, -0.55], rot: X90 });
    part(g, new THREE.BoxGeometry(0.2, 0.2, 0.32), DARK(), { pos: [0, 0, 0.1] });
    part(g, new THREE.CylinderGeometry(0.16, 0.16, 0.14, 14), mat('#3c6e8f', { metal: 0.4, rough: 0.5 }), {
      pos: [0, -0.2, 0.05],
      rot: [0, 0, Math.PI / 2],
    });
    part(g, new THREE.BoxGeometry(0.06, 0.1, 0.22), WOOD(), { pos: [0, 0.15, 0.1] });
  },
  icicle(g) {
    // Long crystal rifle: wooden stock, ice barrel and a scope
    part(g, new THREE.BoxGeometry(0.1, 0.13, 0.36), WOOD(), { pos: [0, -0.02, 0.38], rot: [0.12, 0, 0] });
    part(g, new THREE.BoxGeometry(0.1, 0.12, 0.3), DARK(), { pos: [0, 0, 0.05] });
    part(g, new THREE.ConeGeometry(0.05, 0.75, 6), ICE(), { pos: [0, 0.01, -0.47], rot: [-Math.PI / 2, 0, 0] });
    part(g, new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), STEEL(), { pos: [0, 0.11, 0.03], rot: X90 });
    part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8), glow('#8ee8ff'), { pos: [0, 0.11, -0.09], rot: X90 });
    for (const z of [-0.25, -0.45]) {
      part(g, new THREE.OctahedronGeometry(0.05), ICE(), { pos: [0, 0.07, z], scale: [0.6, 1.4, 0.6] });
    }
  },
  avalanche(g) {
    // Chunky tube launcher with a snowball shell peeking out
    part(g, new THREE.CylinderGeometry(0.14, 0.14, 0.8, 12, 1, true), mat('#4f6b3a', { rough: 0.8, double: true }), {
      pos: [0, 0, -0.05],
      rot: X90,
    });
    for (const z of [-0.45, 0.35]) {
      part(g, new THREE.TorusGeometry(0.145, 0.035, 6, 14), STEEL(), { pos: [0, 0, z] });
    }
    part(g, lumpy(0.11, 1, 0.1, 302), SNOW(), { pos: [0, 0, -0.38] });
    part(g, new THREE.BoxGeometry(0.07, 0.18, 0.09), DARK(), { pos: [0, -0.2, 0.05] });
    part(g, new THREE.BoxGeometry(0.05, 0.12, 0.12), DARK(), { pos: [0, 0.18, -0.1] });
  },
  snowbomb(g) {
    part(g, lumpy(0.2, 1, 0.06, 303), SNOW(), {});
    part(g, new THREE.TorusGeometry(0.2, 0.025, 6, 18), DARK(), { rot: X90 });
    part(g, new THREE.CylinderGeometry(0.06, 0.07, 0.07, 8), DARK(), { pos: [0, 0.21, 0] });
    part(g, new THREE.CylinderGeometry(0.012, 0.012, 0.14, 5), mat('#a07a4a'), { pos: [0.03, 0.29, 0], rot: [0, 0, -0.4] });
    part(g, new THREE.SphereGeometry(0.03, 6, 4), glow('#ffb347'), { pos: [0.06, 0.36, 0] });
  },
  cocoa(g) {
    // Steaming mug with marshmallows
    const mug = mat('#b8352b', { rough: 0.5 });
    part(g, new THREE.CylinderGeometry(0.15, 0.13, 0.3, 14), mug, {});
    part(g, new THREE.TorusGeometry(0.08, 0.025, 6, 12), mug, { pos: [0.17, 0, 0] });
    part(g, new THREE.CylinderGeometry(0.135, 0.135, 0.02, 14), mat('#5a3120'), { pos: [0, 0.14, 0] });
    for (const [x, z] of [[0.04, 0.03], [-0.05, -0.02], [0.0, -0.06]]) {
      part(g, new THREE.BoxGeometry(0.05, 0.04, 0.05), mat('#fbf4ea'), { pos: [x, 0.16, z], rot: [0, x * 20, 0] });
    }
    for (const [x, h] of [[-0.04, 0.2], [0.04, 0.26]]) {
      part(g, new THREE.SphereGeometry(0.035, 6, 4), glow('#ffffff', 0.5), { pos: [x, h, 0], scale: [1, 1.8, 1] });
    }
  },
  thermos(g) {
    const body = mat('#2f7d5b', { metal: 0.5, rough: 0.35 });
    part(g, new THREE.CylinderGeometry(0.12, 0.12, 0.42, 14), body, {});
    part(g, new THREE.CylinderGeometry(0.125, 0.125, 0.05, 14), STEEL(), { pos: [0, 0.12, 0] });
    part(g, new THREE.CylinderGeometry(0.1, 0.12, 0.12, 14), STEEL(), { pos: [0, 0.27, 0] });
    part(g, new THREE.CylinderGeometry(0.125, 0.125, 0.06, 14), mat('#e8d9b5'), { pos: [0, -0.08, 0] });
    part(g, new THREE.TorusGeometry(0.1, 0.022, 6, 12, Math.PI), DARK(), { pos: [0, 0.02, -0.12], rot: [0, Math.PI / 2, Math.PI / 2] });
  },
  scarf(g) {
    // Knitted scarf rolled into a loop with tails
    const wool = mat('#c0392b', { flat: true });
    const stripe = mat('#f2e6d0', { flat: true });
    part(g, new THREE.TorusGeometry(0.17, 0.07, 6, 16), wool, { rot: [1.2, 0, 0] });
    part(g, new THREE.TorusGeometry(0.17, 0.072, 6, 16, 0.6), stripe, { rot: [1.2, 0, 0.4] });
    part(g, new THREE.BoxGeometry(0.12, 0.34, 0.05), wool, { pos: [0.08, -0.2, 0.1], rot: [0.3, 0, 0.15] });
    part(g, new THREE.BoxGeometry(0.12, 0.06, 0.052), stripe, { pos: [0.1, -0.3, 0.13], rot: [0.3, 0, 0.15] });
  },
  parka(g) {
    // Folded puffy parka with a fur-lined hood
    const shell = mat('#2e5c8a', { rough: 0.45 });
    part(g, new THREE.BoxGeometry(0.5, 0.14, 0.38), shell, {});
    for (const z of [-0.1, 0.05]) {
      part(g, new THREE.CylinderGeometry(0.075, 0.075, 0.5, 10), shell, { pos: [0, 0.05, z], rot: [0, 0, Math.PI / 2] });
    }
    part(g, new THREE.TorusGeometry(0.14, 0.06, 6, 14), mat('#d9c7a3', { flat: true, rough: 1 }), {
      pos: [0, 0.1, 0.16],
      rot: [1.3, 0, 0],
    });
    part(g, new THREE.BoxGeometry(0.025, 0.02, 0.36), STEEL(), { pos: [0, 0.08, 0] });
  },
  snowpile(g) {
    // Packed mound of ready-made snowballs
    part(g, lumpy(0.28, 1, 0.12, 304), SNOW(), { pos: [0, -0.12, 0], scale: [1, 0.45, 1] });
    const ball = mat('#ffffff', { rough: 0.9 });
    for (const [x, y, z] of [[0, 0.02, 0], [0.12, -0.02, 0.06], [-0.1, -0.03, 0.08], [0.02, -0.02, -0.12], [-0.06, 0.1, -0.02], [0.07, 0.1, 0.04]]) {
      part(g, new THREE.SphereGeometry(0.075, 10, 8), ball, { pos: [x, y, z] });
    }
  },
  brrzerk(g) {
    // Angry red ice crystal with fangs, caged in frost spikes
    part(g, new THREE.IcosahedronGeometry(0.22, 0), mat('#d92a2a', { rough: 0.2, metal: 0.2, flat: true }), {});
    part(g, new THREE.IcosahedronGeometry(0.3, 0), glow('#ff5040', 0.25), {});
    for (const side of [-1, 1]) {
      part(g, new THREE.BoxGeometry(0.1, 0.03, 0.03), glow('#fff2a8'), { pos: [side * 0.07, 0.07, 0.2], rot: [0, 0, side * 0.4] });
      part(g, new THREE.ConeGeometry(0.025, 0.08, 4), mat('#f4f1ea'), { pos: [side * 0.05, -0.08, 0.19], rot: [Math.PI, 0, 0] });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      part(g, new THREE.ConeGeometry(0.04, 0.2, 5), ICE(), {
        pos: [Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0],
        rot: [0, 0, a - Math.PI / 2],
      });
    }
  },
  whiteout(g) {
    // Swirling blizzard orb
    part(g, new THREE.IcosahedronGeometry(0.13, 1), glow('#5cc8ff'), {});
    part(g, new THREE.IcosahedronGeometry(0.2, 1), glow('#ffffff', 0.6), {});
    part(g, new THREE.IcosahedronGeometry(0.3, 1), glow('#bfe8ff', 0.3), {});
    for (let i = 0; i < 3; i++) {
      part(g, new THREE.TorusGeometry(0.28 + i * 0.04, 0.015, 4, 24, Math.PI * 1.3), glow('#8fd8ff', 0.9), {
        rot: [i * 1.1, i * 0.7, 0],
      });
    }
  },
  sugarrush(g) {
    // Candy-cane lightning bolt in a pink glow
    const red = mat('#e23b4a', { rough: 0.3 });
    const white = mat('#fbf6f0', { rough: 0.3 });
    const bolt: [number, number, number, number][] = [
      [0.05, 0.2, 0, 0.5],
      [-0.03, 0.02, 0, -0.9],
      [0.04, -0.17, 0, 0.5],
    ];
    bolt.forEach(([x, y, z, rz], i) => {
      part(g, new THREE.BoxGeometry(0.09, 0.24, 0.09), i % 2 ? white : red, { pos: [x, y, z], rot: [0, 0, rz] });
    });
    part(g, new THREE.SphereGeometry(0.3, 14, 10), glow('#ff8fc8', 0.22), {});
  },
};

/** A fresh model for a pickup kind. Geometry is per model; materials are shared. */
export function buildPickupModel(kind: PickupKind): THREE.Group {
  const g = new THREE.Group();
  BUILDERS[kind](g);
  return g;
}
