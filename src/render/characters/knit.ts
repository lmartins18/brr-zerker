// Loud knit: a chunky 90s sweater in bold, clashing vertical stripes.
// Fitted to the torso like the bubble jacket, but snug, with ribbed hem, collar and cuffs.

import * as THREE from 'three';
import { mat, part, rng } from './parts';
import { radiusAt, type JacketFit } from './streetwear';

const PALETTE = ['#1f3f93', '#d23a2a', '#f0b429', '#1f8a6a', '#6a2b86', '#ece3cf', '#e2702a', '#4fb3d9', '#17171a'].map(
  (c) => new THREE.Color(c),
);

// One shared material: colour comes from the faces, flat shading makes the stitches read as raised.
const yarn = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 });

/**
 * Paints faces in vertical stripes of mixed widths and clashing colours, with the odd stripe
 * stepping to a new colour partway up so it reads as knitting rather than paint. Every second
 * column is pushed out a little, so the stripes stand up as raised ribs. `cols` = segments around.
 */
function paint(geo: THREE.BufferGeometry, cols: number, seed: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const rand = rng(seed);
  // Stripe colour for each column: runs of 1-3 columns, each a new palette colour.
  const stripe: number[] = [];
  let colour = Math.floor(rand() * PALETTE.length);
  while (stripe.length < cols) {
    const width = 1 + Math.floor(rand() * 3);
    colour = (colour + 1 + Math.floor(rand() * (PALETTE.length - 1))) % PALETTE.length;
    for (let w = 0; w < width && stripe.length < cols; w++) stripe.push(colour);
  }
  const step = stripe.map(() => (rand() < 0.3 ? 1 + Math.floor(rand() * 3) : 0)); // stripes that change colour
  const stepAt = stripe.map(() => rand());

  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
  const height = Math.max(1e-6, box.max.y - box.min.y);
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const col = Math.min(cols - 1, Math.floor(((Math.atan2(x, z) + Math.PI) / (Math.PI * 2)) * cols));
    const up = (y - box.min.y) / height;
    const c = PALETTE[(stripe[col] + (up > stepAt[col] ? step[col] : 0)) % PALETTE.length];
    for (let v = 0; v < 3; v++) c.toArray(colors, (i + v) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  // Ribs: alternate column edges in and out. Depends only on the angle, so shared corners agree.
  for (let i = 0; i < pos.count; i++) {
    const edge = Math.round(((Math.atan2(pos.getX(i), pos.getZ(i)) + Math.PI) / (Math.PI * 2)) * cols);
    const k = edge % 2 ? 0.985 : 1.015;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

const COLS = 48;

export function buildKnit(fit: JacketFit, armParent?: (side: number) => THREE.Object3D | undefined): THREE.Group {
  const g = new THREE.Group();
  const rib = mat('#17171a', { rough: 1, flat: true });
  const p = fit.profile;
  const y0 = p[0][0];
  const y1 = p[p.length - 1][0];
  const z = fit.z ?? 0;
  const depth = fit.depth ?? 1;
  const rows = 8;

  // Body: a lathe following the torso profile, a little proud of the surface.
  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= rows; i++) {
    const y = y0 + ((y1 - y0) * i) / rows;
    points.push(new THREE.Vector2(radiusAt(p, y) + 0.04, y));
  }
  part(g, paint(new THREE.LatheGeometry(points, COLS), COLS, 7), yarn, { pos: [0, 0, z], scale: [1, 1, depth] });

  // Ribbed hem and crew collar.
  part(g, new THREE.TorusGeometry(radiusAt(p, y0) + 0.04, 0.045, 6, COLS), rib, {
    pos: [0, y0, z],
    rot: [Math.PI / 2, 0, 0],
    scale: [1, depth, 1],
  });
  part(g, new THREE.TorusGeometry(radiusAt(p, y1) * 0.8, 0.06, 6, COLS), rib, {
    pos: [0, y1 + 0.03, z],
    rot: [Math.PI / 2, 0, 0],
    scale: [1, depth, 1],
  });

  if (fit.sleeve) {
    const s = fit.sleeve;
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * s.pos[0], s.pos[1], s.pos[2]);
      arm.rotation.set(s.rot[0], side * s.rot[1], side * s.rot[2]);
      (armParent?.(side) ?? g).add(arm);
      const r = s.r * 1.08;
      part(arm, paint(new THREE.CylinderGeometry(r, r, s.len, 20, 4, true), 20, 11 + side), yarn);
      part(arm, new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), rib, { pos: [0, s.len / 2, 0] });
      part(arm, new THREE.TorusGeometry(r, s.r * 0.25, 6, 12), rib, { pos: [0, -s.len / 2, 0], rot: [Math.PI / 2, 0, 0] });
    }
  }
  return g;
}
