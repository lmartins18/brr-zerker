import { Euler, Vector3 } from 'three';
import type { Block, MapData } from '../content/maps/types';

/** A point on the minimap, in pixels from its center (y grows downward, like the canvas). */
export interface MinimapPoint {
  x: number;
  y: number;
}

/**
 * World offset (dx, dz) from the viewer → minimap pixels from the center, heading-up: the viewer's facing
 * (yaw 0 looks down −Z) always points up, and their right points right. Writes into `out` (no allocation).
 */
export function worldToMinimap(dx: number, dz: number, yaw: number, scale: number, out: MinimapPoint): MinimapPoint {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  out.x = (dx * cos - dz * sin) * scale;
  out.y = (dx * sin + dz * cos) * scale;
  return out;
}

/** Pulls a point that lies beyond `radius` back onto the rim. Returns true if it was outside. */
export function clampToRadius(point: MinimapPoint, radius: number): boolean {
  const length = Math.hypot(point.x, point.y);
  if (length <= radius) return false;
  point.x *= radius / length;
  point.y *= radius / length;
  return true;
}

/** Floor slabs: unrotated blocks whose top is at (or below) ground level. Drawn as the arena floor, not as walls. */
export function isFloor(block: Block): boolean {
  return !block.rot && block.pos[1] + block.size[1] / 2 <= 0.01;
}

/** Height of a block's highest point above the ground (rotation ignored), for draw order and shading. */
export function blockTop(block: Block): number {
  return block.pos[1] + block.size[1] / 2;
}

/** A block's outline on the floor (x, z): the convex hull of its rotated corners, counter-clockwise. */
export function blockFootprint(block: Block): [number, number][] {
  const [sx, sy, sz] = block.size;
  const euler = new Euler(...(block.rot ?? [0, 0, 0]));
  const corner = new Vector3();
  const points: [number, number][] = [];
  for (const x of [-sx / 2, sx / 2])
    for (const y of [-sy / 2, sy / 2])
      for (const z of [-sz / 2, sz / 2]) {
        corner.set(x, y, z).applyEuler(euler);
        points.push([block.pos[0] + corner.x, block.pos[2] + corner.z]);
      }
  return convexHull(points);
}

/** Andrew's monotone chain. Collinear points are dropped. */
export function convexHull(points: [number, number][]): [number, number][] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

export interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** Everything drawn on the static layer (blocks, domes, ice, pads), in x/z, plus a margin. */
export function mapBounds(map: MapData, margin = 1): Bounds {
  const b = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  const add = (x: number, z: number) => {
    b.minX = Math.min(b.minX, x);
    b.maxX = Math.max(b.maxX, x);
    b.minZ = Math.min(b.minZ, z);
    b.maxZ = Math.max(b.maxZ, z);
  };
  for (const block of map.blocks) for (const [x, z] of blockFootprint(block)) add(x, z);
  for (const dome of map.domes) {
    add(dome.pos[0] - dome.radius, dome.pos[2] - dome.radius);
    add(dome.pos[0] + dome.radius, dome.pos[2] + dome.radius);
  }
  for (const zone of map.ice) {
    add(zone.min[0], zone.min[1]);
    add(zone.max[0], zone.max[1]);
  }
  if (!Number.isFinite(b.minX)) add(0, 0);
  b.minX -= margin;
  b.minZ -= margin;
  b.maxX += margin;
  b.maxZ += margin;
  return b;
}
