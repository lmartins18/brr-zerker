// Hats and neck items in 3D, built for a head/neck 1 unit wide.
// Hats: origin = top of head. Neck items: origin = neck centre.
// index.ts scales them to each character's anchor.

import * as THREE from 'three';
import { furRing, lumpy, mat, part } from './parts';
import { buildFitted } from './streetwear';

const UP_HALF = [0, Math.PI * 2, 0, Math.PI / 2] as const; // top half of a sphere

export function buildHat(id: string): THREE.Group | null {
  if (id === 'fitted') return buildFitted();
  const g = new THREE.Group();
  switch (id) {
    case 'beanie':
      part(g, new THREE.SphereGeometry(0.54, 20, 10, ...UP_HALF), mat('#6e2622'), { pos: [0, -0.16, 0], scale: [1, 1.05, 1] });
      part(g, new THREE.CylinderGeometry(0.56, 0.56, 0.2, 20), mat('#561c19'), { pos: [0, -0.14, 0] });
      part(g, lumpy(0.16, 1, 0.25, 81), mat('#e6dfd2', { flat: true, rough: 1 }), { pos: [0, 0.42, 0] });
      break;
    case 'ushanka':
      part(g, new THREE.SphereGeometry(0.55, 20, 10, ...UP_HALF), mat('#3e2c20'), { pos: [0, -0.14, 0], scale: [1, 0.85, 1] });
      furRing(g, { y: -0.12, radius: 0.55, count: 14, size: 0.16, color: '#9a7d5e', seed: 82, squash: 0.8 });
      for (const side of [-1, 1]) {
        part(g, lumpy(0.2, 1, 0.2, 83 + side), mat('#9a7d5e', { flat: true, rough: 1 }), {
          pos: [side * 0.55, -0.38, -0.02],
          scale: [0.55, 1.4, 1.1],
        });
      }
      break;
    case 'goggles': {
      const strap = mat('#2a2522');
      part(g, new THREE.TorusGeometry(0.53, 0.045, 6, 28), strap, { pos: [0, -0.18, 0], rot: [Math.PI / 2, 0, 0] });
      for (const side of [-1, 1]) {
        part(g, new THREE.CylinderGeometry(0.15, 0.15, 0.1, 16), mat('#e2a33a', { rough: 0.1, metal: 0.4 }), {
          pos: [side * 0.17, -0.12, 0.5],
          rot: [Math.PI / 2 - 0.3, 0, 0],
        });
        part(g, new THREE.TorusGeometry(0.15, 0.035, 6, 16), mat('#5a5f66', { metal: 0.7, rough: 0.4 }), {
          pos: [side * 0.17, -0.12, 0.53],
          rot: [-0.3, 0, 0],
        });
      }
      break;
    }
    case 'viking': {
      const horn = mat('#ece0c2', { rough: 0.5 });
      part(g, new THREE.SphereGeometry(0.56, 20, 10, ...UP_HALF), mat('#8b959d', { metal: 0.7, rough: 0.35 }), { pos: [0, -0.16, 0] });
      part(g, new THREE.CylinderGeometry(0.58, 0.58, 0.14, 20), mat('#b0842c', { metal: 0.8, rough: 0.3 }), { pos: [0, -0.12, 0] });
      for (const side of [-1, 1]) {
        part(g, new THREE.ConeGeometry(0.12, 0.5, 10), horn, { pos: [side * 0.62, 0.08, 0], rot: [0, 0, side * -1.05] });
        part(g, new THREE.ConeGeometry(0.07, 0.32, 8), horn, { pos: [side * 0.86, 0.38, 0], rot: [0, 0, side * -0.35] });
      }
      break;
    }
    default:
      return null;
  }
  return g;
}

export function buildNeck(id: string): THREE.Group | null {
  const g = new THREE.Group();
  switch (id) {
    case 'scarf': {
      const wool = mat('#7a2622', { flat: true });
      part(g, new THREE.TorusGeometry(0.5, 0.13, 8, 24), wool, { rot: [Math.PI / 2, 0, 0] });
      part(g, new THREE.BoxGeometry(0.2, 0.55, 0.07), wool, { pos: [0.22, -0.3, 0.52], rot: [0.2, 0, 0.12] });
      break;
    }
    case 'teeth': {
      const drape = new THREE.Group();
      drape.rotation.x = 0.45; // hang lower at the front
      g.add(drape);
      part(drape, new THREE.TorusGeometry(0.5, 0.02, 6, 28), mat('#3a2a1e'), { rot: [Math.PI / 2, 0, 0] });
      for (const a of [-0.5, -0.25, 0, 0.25, 0.5]) {
        part(drape, new THREE.ConeGeometry(0.045, 0.18, 6), mat('#eee3c8', { rough: 0.5 }), {
          pos: [Math.sin(a) * 0.52, -0.08, Math.cos(a) * 0.52],
          rot: [Math.PI, 0, 0],
        });
      }
      break;
    }
    case 'chain': {
      const gold = mat('#d4a734', { metal: 0.9, rough: 0.25 });
      const drape = new THREE.Group();
      drape.rotation.x = 0.5;
      g.add(drape);
      part(drape, new THREE.TorusGeometry(0.48, 0.045, 8, 32), gold, { rot: [Math.PI / 2, 0, 0] });
      part(g, new THREE.CylinderGeometry(0.12, 0.12, 0.04, 16), gold, { pos: [0, -0.3, 0.5], rot: [Math.PI / 2 - 0.4, 0, 0] });
      break;
    }
    default:
      return null;
  }
  return g;
}
