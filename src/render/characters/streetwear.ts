// NYC winter fits: fitted cap, bubble jacket, wheat boots.
// The cap and boots are built at unit size and scaled by index.ts.
// The jacket is built straight onto each body from its JacketFit.

import * as THREE from 'three';
import { furRing, mat, part, type V3 } from './parts';

/** The torso outline a jacket wraps: [height, radius] from hem to collar. */
export interface JacketFit {
  profile: [number, number][];
  z?: number;
  depth?: number; // front-to-back squash
  /** The right arm (+x). The left one is mirrored. */
  sleeve?: { pos: V3; rot: V3; r: number; len: number };
}

/** Shell colour and the darker tone showing in the quilting seams. */
const PUFFERS: Record<string, { shell: string; seam: string }> = {
  bubble: { shell: '#17191d', seam: '#08090b' },
  'bubble-red': { shell: '#a8221d', seam: '#5a0f0c' },
  'bubble-gold': { shell: '#e2a527', seam: '#8a5a10' },
};

const BOOTS: Record<string, { upper: string; collar: string; sole: string; welt: string; lace: string }> = {
  wheats: { upper: '#cf9547', collar: '#3f2716', sole: '#4a2f1b', welt: '#8a5e36', lace: '#a8743a' },
  blacks: { upper: '#1e1d1c', collar: '#2e2b29', sole: '#2a1f17', welt: '#4a3a2c', lace: '#151413' },
};

const FUR_TRIM = '#d6c4a6';
const UP_HALF = [0, Math.PI * 2, 0, Math.PI / 2] as const;
const FLAT_RING: V3 = [Math.PI / 2, 0, 0]; // torus lying flat, hole facing up

/** Flat-brim fitted cap. Origin = top of head, head 1 unit wide. */
export function buildFitted(): THREE.Group {
  const g = new THREE.Group();
  const navy = mat('#1b2238', { rough: 0.85, flat: true });
  // Structured crown: tall front panels rounding over to a lower back.
  const crown = new THREE.Group();
  crown.rotation.x = -0.12; // front sits higher than the back
  g.add(crown);
  part(crown, new THREE.CylinderGeometry(0.52, 0.56, 0.22, 12), navy, { pos: [0, -0.1, 0] });
  part(crown, new THREE.SphereGeometry(0.52, 12, 6, ...UP_HALF), navy, { pos: [0, 0.01, 0], scale: [1, 0.68, 1] });
  part(crown, new THREE.SphereGeometry(0.05, 8, 6), navy, { pos: [0, 0.36, 0] });
  // Front patch: a white snowflake stitched on the panels.
  const thread = mat('#eef1f4', { rough: 0.9 });
  const flake = new THREE.Group();
  flake.position.set(0, -0.08, 0.53);
  flake.rotation.x = -0.08; // lie flat on the front panels
  crown.add(flake);
  for (const a of [0, Math.PI / 3, -Math.PI / 3]) {
    part(flake, new THREE.BoxGeometry(0.03, 0.17, 0.02), thread, { rot: [0, 0, a] });
  }
  // Dead-straight brim, grey underside, sticker still on.
  const brim = { pos: [0, -0.2, 0.42] as V3, scale: [0.9, 1, 1.15] as V3 };
  part(g, new THREE.CylinderGeometry(0.5, 0.5, 0.045, 20, 1, false, -Math.PI / 2, Math.PI), navy, brim);
  part(g, new THREE.CylinderGeometry(0.49, 0.49, 0.01, 20, 1, false, -Math.PI / 2, Math.PI), mat('#4f555c'), {
    pos: [0, -0.227, 0.42],
    scale: brim.scale,
  });
  part(g, new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16), mat('#d9c46b', { metal: 0.6, rough: 0.3 }), {
    pos: [0.16, -0.172, 0.7],
  });
  return g;
}

/** Quilted puffer: fat baffles stacked up the torso, a stand-up collar, and puffy sleeves. */
/** `armParent(side)` is where each sleeve goes (the arm's joint, so it swings); the jacket itself by default. */
export function buildJacket(
  id: string,
  fit: JacketFit,
  armParent?: (side: number) => THREE.Object3D | undefined,
): THREE.Group | null {
  const c = PUFFERS[id];
  if (!c) return null;
  const g = new THREE.Group();
  const shell = mat(c.shell, { rough: 0.3 });
  const seam = mat(c.seam, { rough: 0.5 });
  const z = fit.z ?? 0;
  const depth = fit.depth ?? 1;
  const p = fit.profile;
  const y0 = p[0][0];
  const y1 = p[p.length - 1][0];
  // A few chunky baffles rather than many thin ones.
  const baffles = Math.max(3, Math.round((y1 - y0) / 0.17));
  const step = (y1 - y0) / baffles;
  const tube = Math.min(0.1, step * 0.62);

  // Dark core so the seams between baffles read as stitching, not gaps.
  for (let i = 1; i < p.length; i++) {
    const [ya, ra] = p[i - 1];
    const [yb, rb] = p[i];
    part(g, new THREE.CylinderGeometry(rb * 1.02, ra * 1.02, yb - ya, 20, 1, true), seam, {
      pos: [0, (ya + yb) / 2, z],
      scale: [1, 1, depth],
    });
  }
  for (let i = 0; i < baffles; i++) {
    const y = y0 + step * (i + 0.5);
    const r = radiusAt(p, y) + tube * 0.25;
    part(g, new THREE.TorusGeometry(r, tube, 8, 28), shell, {
      pos: [0, y, z],
      rot: FLAT_RING,
      scale: [1, depth, (step * 0.5) / tube], // stretched tall so baffles touch
    });
    // Zipper tape, sunk into the front of each baffle so it follows the curve.
    part(g, new THREE.BoxGeometry(0.03, step * 1.02, 0.03), seam, { pos: [0, y, z + (r + tube * 0.85) * depth] });
  }
  // Hem band and stand-up collar, zipped to the chin.
  part(g, new THREE.TorusGeometry(radiusAt(p, y0) + tube * 0.2, tube * 0.55, 6, 28), seam, {
    pos: [0, y0, z],
    rot: FLAT_RING,
    scale: [1, depth, 1],
  });
  const top = radiusAt(p, y1);
  part(g, new THREE.CylinderGeometry(top * 0.84, top * 1.0, tube * 1.8, 20, 1, true), shell, {
    pos: [0, y1 + tube * 0.9, z],
    scale: [1, 1, depth],
  });
  part(g, new THREE.TorusGeometry(top * 0.86, tube * 0.7, 8, 24), shell, {
    pos: [0, y1 + tube * 1.8, z],
    rot: FLAT_RING,
    scale: [1, depth, 1],
  });
  part(g, new THREE.BoxGeometry(0.04, 0.09, 0.03), mat('#c9ccd1', { metal: 0.7, rough: 0.3 }), {
    pos: [0, y1 + tube * 1.2, z + (top * 0.93 + tube * 0.3) * depth],
  });
  // Fur trim round the collar.
  furRing(g, { y: y1 + tube * 2.1, radius: top * 0.92, count: 16, size: Math.max(0.07, tube), color: FUR_TRIM, seed: 91, squash: 0.8, z });

  if (fit.sleeve) {
    const s = fit.sleeve;
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * s.pos[0], s.pos[1], s.pos[2]);
      arm.rotation.set(s.rot[0], side * s.rot[1], side * s.rot[2]);
      (armParent?.(side) ?? g).add(arm);
      part(arm, new THREE.CapsuleGeometry(s.r * 1.1, s.len, 6, 12), shell);
      for (const t of [-0.32, 0, 0.32]) {
        part(arm, new THREE.TorusGeometry(s.r * 1.12, s.r * 0.36, 8, 16), shell, {
          pos: [0, t * s.len, 0],
          rot: FLAT_RING,
          scale: [1, 1, 1.35],
        });
      }
      // Elastic cuff at the wrist.
      part(arm, new THREE.CylinderGeometry(s.r * 1.02, s.r * 1.02, s.r * 0.35, 14), seam, { pos: [0, -s.len * 0.56, 0] });
    }
  }
  return g;
}

export function radiusAt(profile: [number, number][], y: number): number {
  for (let i = 1; i < profile.length; i++) {
    const [ya, ra] = profile[i - 1];
    const [yb, rb] = profile[i];
    if (y <= yb) return ra + ((rb - ra) * (y - ya)) / (yb - ya);
  }
  return profile[profile.length - 1][1];
}

/** One work boot, toe to +z. Origin = bottom of the sole, boot 1 unit wide. */
export function buildBoot(id: string): THREE.Group | null {
  const c = BOOTS[id];
  if (!c) return null;
  const g = new THREE.Group();
  const upper = mat(c.upper, { rough: 1, flat: true });
  const sole = mat(c.sole, { rough: 0.95, flat: true });
  const lace = mat(c.lace, { rough: 0.9 });

  // Chunky lug sole with a stitched welt on top.
  part(g, new THREE.BoxGeometry(1.12, 0.22, 1.7), sole, { pos: [0, 0.11, 0.05] });
  part(g, new THREE.BoxGeometry(1.08, 0.07, 1.64), mat(c.welt, { rough: 0.9 }), { pos: [0, 0.255, 0.06] });

  // Octagonal leather shaft, vamp, and a fat rounded toe box.
  part(g, new THREE.CylinderGeometry(0.54, 0.58, 1.02, 8), upper, {
    pos: [0, 0.8, -0.3],
    rot: [0, Math.PI / 8, 0],
  });
  // Toe box runs the full width and length of the sole and sits down in the welt, so it reads as one boot.
  part(g, new THREE.CapsuleGeometry(0.5, 0.4, 4, 10), upper, {
    pos: [0, 0.48, 0.2],
    rot: [Math.PI / 2, 0, 0],
    scale: [1.06, 1, 0.54],
  });

  // Padded collar with the tongue flopping forward out of it.
  part(g, new THREE.TorusGeometry(0.5, 0.14, 8, 16), mat(c.collar, { rough: 0.7, flat: true }), {
    pos: [0, 1.31, -0.3],
    rot: FLAT_RING,
  });
  part(g, new THREE.BoxGeometry(0.44, 0.5, 0.08), upper, { pos: [0, 1.24, 0.22], rot: [0.32, 0, 0] });

  // Criss-cross laces up the front of the shaft.
  for (const y of [0.78, 0.96, 1.14]) {
    for (const side of [-1, 1]) {
      part(g, new THREE.BoxGeometry(0.46, 0.045, 0.04), lace, { pos: [0, y, 0.22], rot: [0, 0, side * 0.32] });
    }
  }
  return g;
}
