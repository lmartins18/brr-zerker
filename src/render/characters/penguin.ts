// Penguin: a scrappy raider. Snowball bandolier, crest plumes.

import * as THREE from 'three';
import type { Skin } from '../../content/characters';
import { emptyRig, limb, mat, part, sternEyes, type Built } from './parts';

const LEATHER = '#4a3020';

export function buildPenguin(s: Skin): Built {
  const g = new THREE.Group();
  const rig = emptyRig();
  const body = mat(s.body, { rough: 0.6 });
  const accent = mat(s.accent);

  for (const side of [-1, 1]) {
    const foot = limb(g, rig.legs, side, [side * 0.18, 0.4, 0.04]);
    part(foot, new THREE.SphereGeometry(0.16, 12, 8), accent, { pos: [side * 0.18, 0.05, 0.12], scale: [1, 0.4, 1.6] });
    // Flippers, held out and ready
    const flipper = limb(g, rig.arms, side, [side * 0.5, 1.02, 0.02]);
    part(flipper, new THREE.SphereGeometry(0.17, 12, 10), body, {
      pos: [side * 0.55, 0.78, 0.02],
      rot: [0, 0, side * 0.5],
      scale: [0.4, 1.5, 0.85],
    });
    // Crest plumes swept back from the brows
    part(g, new THREE.ConeGeometry(0.045, 0.32, 6), accent, {
      pos: [side * 0.24, 1.38, 0.14],
      rot: [-1.15, 0, side * -0.55],
    });
  }

  part(g, new THREE.SphereGeometry(0.5, 28, 20), body, { pos: [0, 0.78, 0], scale: [1.05, 1.5, 0.95] });
  part(g, new THREE.SphereGeometry(0.4, 24, 16), mat(s.belly), { pos: [0, 0.7, 0.17], scale: [1, 1.4, 0.75] });

  sternEyes(g, { y: 1.26, z: 0.4, spread: 0.14, r: 0.04, eye: '#111', brow: s.body, white: true });
  part(g, new THREE.ConeGeometry(0.085, 0.3, 8), accent, { pos: [0, 1.14, 0.52], rot: [Math.PI / 2, 0, 0], scale: [1.2, 1, 0.7] });

  // Bandolier across the chest with spare snowballs
  const sash = new THREE.Group();
  sash.position.set(0, 0.82, 0.01);
  sash.rotation.z = 0.55;
  sash.scale.set(1.04, 1, 0.94);
  g.add(sash);
  part(sash, new THREE.TorusGeometry(0.5, 0.035, 8, 32), mat(LEATHER), { rot: [Math.PI / 2, 0, 0] });
  for (const t of [-0.45, 0, 0.45]) {
    part(sash, new THREE.SphereGeometry(0.065, 10, 8), mat('#f7fbff', { rough: 0.95 }), {
      pos: [Math.sin(t) * 0.55, 0, Math.cos(t) * 0.55],
    });
  }

  return {
    root: g,
    head: { pos: [0, 1.5, 0], w: 0.66 },
    neck: { pos: [0, 0.98, 0.04], w: 1.08 },
    rig,
    feet: { pos: [0.18, 0, 0.12], w: 0.3 },
    torso: { profile: [[0.46, 0.52], [0.76, 0.57], [0.92, 0.54]], z: 0.03 },
  };
}
