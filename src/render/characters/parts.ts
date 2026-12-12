// Building blocks for the low-poly character models.
// Units: metres, feet on y=0, facing +z.

import * as THREE from 'three';
import type { JacketFit } from './streetwear';

export type V3 = [number, number, number];

/** Where a hat or neck item attaches: centre point and the width to scale to. */
export interface Anchor {
  pos: V3;
  w: number;
}

export interface Built {
  root: THREE.Group;
  head: Anchor; // top of the head
  neck: Anchor;
  rig: Rig;
  feet: Anchor; // right foot (+x); the left is mirrored
  torso: JacketFit;
}

/** A joint the in-game view swings: rotate `joint` about x to swing the limb forward and back. */
export interface Limb {
  joint: THREE.Group;
  /** -1 = the character's right (-x), 1 = its left (+x). */
  side: number;
}

/** Limbs that walk. Menus never touch these, so models look the same there. */
export interface Rig {
  legs: Limb[];
  arms: Limb[];
}

export const emptyRig = (): Rig => ({ legs: [], arms: [] });

/**
 * Adds a limb joint at `at` (hip or shoulder) and returns a group to build the limb in,
 * using the same model coordinates as everything else.
 */
export function limb(parent: THREE.Object3D, limbs: Limb[], side: number, at: V3): THREE.Group {
  const joint = new THREE.Group();
  joint.position.set(...at);
  parent.add(joint);
  const local = new THREE.Group();
  local.position.set(-at[0], -at[1], -at[2]);
  joint.add(local);
  limbs.push({ joint, side });
  return local;
}

interface MatOpts {
  flat?: boolean;
  metal?: number;
  rough?: number;
  double?: boolean;
}

// Materials are shared by every model and never disposed.
const mats = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${o.flat}|${o.metal}|${o.rough}|${o.double}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      flatShading: !!o.flat,
      metalness: o.metal ?? 0,
      roughness: o.rough ?? 0.85,
      side: o.double ? THREE.DoubleSide : THREE.FrontSide,
    });
    mats.set(key, m);
  }
  return m;
}

export interface Place {
  pos?: V3;
  rot?: V3;
  scale?: number | V3;
}

export function part(parent: THREE.Object3D, geom: THREE.BufferGeometry, m: THREE.Material, p: Place = {}) {
  const mesh = new THREE.Mesh(geom, m);
  if (p.pos) mesh.position.set(...p.pos);
  if (p.rot) mesh.rotation.set(...p.rot);
  if (typeof p.scale === 'number') mesh.scale.setScalar(p.scale);
  else if (p.scale) mesh.scale.set(...p.scale);
  parent.add(mesh);
  return mesh;
}

/** Small seeded random, so fur looks the same every time a model is built. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lumpy low-poly sphere. Matching corners move together so there are no cracks. */
export function lumpy(radius: number, detail: number, amount: number, seed: number) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const pos = g.attributes.position;
  const rand = rng(seed);
  const pushed = new Map<string, number>();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = pushed.get(key);
    if (k === undefined) pushed.set(key, (k = 1 + (rand() - 0.5) * 2 * amount));
    pos.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

export interface FurRing {
  y: number;
  radius: number;
  count: number;
  size: number;
  color: string;
  seed: number;
  /** Fraction of a full circle, centred on the back. Default: full ring. */
  arc?: number;
  z?: number;
  squash?: number;
}

/** A ring of shaggy fur clumps: collars, cuffs, hems, pelts. */
export function furRing(parent: THREE.Object3D, o: FurRing) {
  const rand = rng(o.seed);
  const m = mat(o.color, { flat: true, rough: 1 });
  const arc = (o.arc ?? 1) * Math.PI * 2;
  for (let i = 0; i < o.count; i++) {
    // Angle 0 faces the camera (+z); π is the back.
    const a = o.arc ? Math.PI + (i / Math.max(1, o.count - 1) - 0.5) * arc : (i / o.count) * arc;
    const r = o.radius * (0.94 + rand() * 0.12);
    const s = o.size * (0.8 + rand() * 0.45);
    part(parent, lumpy(s, 0, 0.35, o.seed * 31 + i), m, {
      pos: [Math.sin(a) * r, o.y + (rand() - 0.5) * o.size * 0.6, (o.z ?? 0) + Math.cos(a) * r],
      rot: [rand() * 3, rand() * 3, rand() * 3],
      scale: [1, o.squash ?? 1, 1],
    });
  }
}

/** Two eyes with heavy, angled brows. */
export function sternEyes(
  parent: THREE.Object3D,
  o: { y: number; z: number; spread: number; r: number; eye: string; brow: string; white?: boolean },
) {
  for (const side of [-1, 1]) {
    const x = side * o.spread;
    if (o.white) part(parent, new THREE.SphereGeometry(o.r * 1.7, 12, 8), mat('#f4f1ea'), { pos: [x, o.y, o.z - o.r * 0.6] });
    part(parent, new THREE.SphereGeometry(o.r, 10, 8), mat(o.eye, { rough: 0.3 }), { pos: [x, o.y, o.z] });
    // Inner end lower = scowl.
    part(parent, new THREE.BoxGeometry(o.r * 4.2, o.r * 1.1, o.r * 1.4), mat(o.brow), {
      pos: [x, o.y + o.r * 2.1, o.z + o.r * 0.2],
      rot: [0, 0, side * 0.38],
    });
  }
}
