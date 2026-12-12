import { describe, expect, it } from 'vitest';
import { iglooYard } from '../content/maps/iglooYard';
import { blockFootprint, clampToRadius, convexHull, isFloor, mapBounds, worldToMinimap } from './minimapMath';

const at = (dx: number, dz: number, yaw: number, scale = 1) => {
  const p = worldToMinimap(dx, dz, yaw, scale, { x: 0, y: 0 });
  return { x: +p.x.toFixed(6) + 0, y: +p.y.toFixed(6) + 0 };
};
/** The player's forward and right in world (x, z), as the game defines them. */
const forward = (yaw: number) => [-Math.sin(yaw), -Math.cos(yaw)] as const;
const right = (yaw: number) => [Math.cos(yaw), -Math.sin(yaw)] as const;

describe('worldToMinimap (heading-up)', () => {
  it('at yaw 0, −Z is up and +X is right', () => {
    expect(at(0, -10, 0)).toEqual({ x: 0, y: -10 });
    expect(at(10, 0, 0)).toEqual({ x: 10, y: 0 });
  });

  it('always puts whatever the player faces straight up, and their right to the right', () => {
    for (const yaw of [0.3, Math.PI / 2, 2, Math.PI, -1.2, 5]) {
      const [fx, fz] = forward(yaw);
      expect(at(fx * 7, fz * 7, yaw)).toEqual({ x: 0, y: -7 });
      const [rx, rz] = right(yaw);
      expect(at(rx * 3, rz * 3, yaw)).toEqual({ x: 3, y: 0 });
    }
  });

  it('turning left (yaw +90°, facing −X) puts +X behind and −Z on the right', () => {
    expect(at(5, 0, Math.PI / 2)).toEqual({ x: 0, y: 5 });
    expect(at(0, -5, Math.PI / 2)).toEqual({ x: 5, y: 0 });
  });

  it('scales meters to pixels and keeps distances', () => {
    const p = at(3, 4, 1.1, 2.5);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(12.5);
  });

  it('writes into the point it is given', () => {
    const out = { x: 0, y: 0 };
    expect(worldToMinimap(1, 2, 0, 1, out)).toBe(out);
  });
});

describe('clampToRadius', () => {
  it('leaves points inside alone', () => {
    const p = { x: 3, y: -4 };
    expect(clampToRadius(p, 5)).toBe(false);
    expect(p).toEqual({ x: 3, y: -4 });
  });

  it('pulls points outside onto the rim, keeping their direction', () => {
    const p = { x: 30, y: -40 };
    expect(clampToRadius(p, 10)).toBe(true);
    expect(p.x).toBeCloseTo(6);
    expect(p.y).toBeCloseTo(-8);
  });
});

describe('map geometry', () => {
  it('treats only the ground slab as floor', () => {
    expect(iglooYard.blocks.filter(isFloor)).toHaveLength(1);
  });

  it('an unrotated block footprint is its x/z rectangle', () => {
    const hull = blockFootprint({ pos: [2, 1, -3], size: [4, 2, 6], color: 0 });
    expect(hull).toHaveLength(4);
    const xs = hull.map(([x]) => x);
    const zs = hull.map(([, z]) => z);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]).toEqual([0, 4, -6, 0]);
  });

  it('a ramp tilted about X keeps its width and shortens to its run', () => {
    const angle = Math.atan2(3, 8);
    const hull = blockFootprint({ pos: [0, 1, 8], size: [6, 0.4, Math.hypot(3, 8)], rot: [angle, 0, 0], color: 0 });
    const xs = hull.map(([x]) => x);
    const zs = hull.map(([, z]) => z);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6);
    // 8 m run plus the slab's thickness seen from above
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(8 + 0.4 * Math.sin(angle));
  });

  it('a block turned 45° about Y becomes a diamond', () => {
    const hull = blockFootprint({ pos: [0, 0, 0], size: [2, 1, 2], rot: [0, Math.PI / 4, 0], color: 0 });
    expect(hull).toHaveLength(4);
    for (const [x, z] of hull) expect(Math.hypot(x, z)).toBeCloseTo(Math.SQRT2);
  });

  it('convexHull drops interior points', () => {
    expect(convexHull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2]])).toHaveLength(4);
  });

  it('bounds cover Igloo Yard including its perimeter walls', () => {
    const b = mapBounds(iglooYard, 0);
    expect(b).toEqual({ minX: -31, minZ: -31, maxX: 31, maxZ: 31 });
  });
});
