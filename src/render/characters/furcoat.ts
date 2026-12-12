// Fur coat: a long leather overcoat with a huge fur collar, fur placket, cuffs and hem.
// Fitted from the same JacketFit as the bubble jacket, but runs longer, down towards the knees.

import * as THREE from 'three';
import { furRing, lumpy, mat, part } from './parts';
import { radiusAt, type JacketFit } from './streetwear';

const LEATHER = '#3e2a1f';
const FUR = '#b89a78';

export function buildFurCoat(fit: JacketFit, armParent?: (side: number) => THREE.Object3D | undefined): THREE.Group {
  const g = new THREE.Group();
  const leather = mat(LEATHER, { rough: 0.55 });
  const fur = mat(FUR, { flat: true, rough: 1 });
  const p = fit.profile;
  const top = p[p.length - 1][0];
  const z = fit.z ?? 0;
  const depth = fit.depth ?? 1;
  // Hang below the fitted hem: a third of the torso height again, flaring out, but never into the floor.
  const hem = Math.max(0.3, p[0][0] - (top - p[0][0]) * 0.35);
  const rTop = radiusAt(p, top) + 0.03;
  const rWaist = radiusAt(p, p[0][0]) + 0.05;
  const rHem = rWaist * 1.12;

  const points = [
    new THREE.Vector2(rHem, hem),
    new THREE.Vector2(rWaist, p[0][0]),
    ...p.slice(1).map(([y]) => new THREE.Vector2(radiusAt(p, y) + 0.04, y)),
  ];
  part(g, new THREE.LatheGeometry(points, 24), mat(LEATHER, { rough: 0.55, double: true }), {
    pos: [0, 0, z],
    scale: [1, 1, depth],
  });

  // Fur: double collar up to the jaw, a placket down the front, and the hem.
  // Collar sized to the body and kept below the jaw, so it frames the face instead of hiding it.
  const size = Math.min(0.15, Math.max(0.09, rTop * 0.26));
  furRing(g, { y: top - size * 0.1, radius: rTop * 0.95, count: 16, size, color: FUR, seed: 52, squash: 0.75, z });
  furRing(g, { y: top - size * 1.1, radius: rTop * 1.12, count: 18, size: size * 0.95, color: FUR, seed: 53, squash: 0.75, z });
  furRing(g, { y: hem, radius: rHem, count: 18, size: 0.12, color: FUR, seed: 51, squash: 0.85, z });
  for (let y = hem + 0.12; y < top - size; y += 0.14) {
    const r = radiusAt(p, Math.max(y, p[0][0])) + 0.05;
    part(g, lumpy(0.085, 0, 0.35, y * 100), fur, { pos: [0, y, z + r * depth] });
  }

  if (fit.sleeve) {
    const s = fit.sleeve;
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * s.pos[0], s.pos[1], s.pos[2]);
      arm.rotation.set(s.rot[0], side * s.rot[1], side * s.rot[2]);
      (armParent?.(side) ?? g).add(arm);
      part(arm, new THREE.CapsuleGeometry(s.r * 1.1, s.len, 6, 12), leather);
      part(arm, lumpy(s.r * 1.1, 1, 0.3, 40 + side), fur, { pos: [0, -s.len * 0.55, 0], scale: [1.3, 0.75, 1.3] });
    }
  }
  return g;
}
