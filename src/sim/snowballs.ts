import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import type { WeaponId } from '../content/pickups';
import { WEAPONS } from '../content/weapons';
import type { Arena } from './arena';

const MAX_AGE = 4;
/** Below this speed a bouncing bomb settles and waits for its fuse. */
const REST_SPEED = 1.5;

export interface Snowball {
  position: Vector3;
  velocity: Vector3;
  age: number;
  /** The thrower's collider, which the ball ignores. Null if the thrower already left. */
  owner: RAPIER.Collider | null;
  /** Thrown by the local player. Only the thrower's own simulation decides hits. */
  mine: boolean;
  weapon: WeaponId;
  /** Multiplier on the weapon's damage (Snowpack, Brr-zerk), set by the thrower. 0 for other players' shots. */
  power: number;
  /** Settled bomb waiting for its fuse. */
  resting: boolean;
}

/** A projectile touched something: the collider, where, and which way the surface faces. */
export type HitCallback = (ball: Snowball, collider: RAPIER.Collider, point: Vector3, normal: Vector3) => void;
/** A splash weapon went off at `point`. */
export type BurstCallback = (ball: Snowball, point: Vector3) => void;

const direction = new Vector3();
/** [fx] Impact point and surface normal handed to onHit. Reused every hit, so copy them if you keep them. */
const hitPoint = new Vector3();
const hitNormal = new Vector3();
const side = new Vector3();
const up = new Vector3();

/** Small seeded random, so every client spreads the same shot's pellets the same way. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Unit directions for one shot's pellets: `aim` nudged inside the weapon's spread cone. */
export function pelletDirections(weapon: WeaponId, aim: Vector3, seed: number): Vector3[] {
  const def = WEAPONS[weapon];
  const forward = aim.clone().normalize();
  if (def.spread === 0) return Array.from({ length: def.pellets }, () => forward.clone());
  side.set(0, 1, 0).cross(forward);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  up.copy(forward).cross(side).normalize();
  const random = rng(seed);
  return Array.from({ length: def.pellets }, () => {
    // Uniform over the cone's disc
    const r = Math.sqrt(random()) * def.spread;
    const a = random() * Math.PI * 2;
    return forward
      .clone()
      .addScaledVector(side, Math.cos(a) * r)
      .addScaledVector(up, Math.sin(a) * r)
      .normalize();
  });
}

/** Projectiles in flight. Each tick casts a ray along the path travelled, so fast ones can't tunnel through walls. */
export class Snowballs {
  readonly active: Snowball[] = [];
  /** Which colliders are players: bombs bounce off everything else. Set by whoever owns the player list. */
  isPlayer: (collider: RAPIER.Collider) => boolean = () => false;
  private readonly arena: Arena;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  constructor(arena: Arena) {
    this.arena = arena;
  }

  /** A plain snowball. */
  throw(origin: Vector3, aim: Vector3, owner: RAPIER.Collider | null, mine: boolean) {
    this.fire('snowball', origin, aim, owner, mine, 0, mine ? 1 : 0);
  }

  /** One shot of any weapon. `seed` spreads the pellets the same way on every client. */
  fire(weapon: WeaponId, origin: Vector3, aim: Vector3, owner: RAPIER.Collider | null, mine: boolean, seed: number, power: number) {
    const def = WEAPONS[weapon];
    for (const dir of pelletDirections(weapon, aim, seed)) {
      this.active.push({
        position: origin.clone(),
        velocity: dir.multiplyScalar(def.speed),
        age: 0,
        owner,
        mine,
        weapon,
        power,
        resting: false,
      });
    }
  }

  tick(dt: number, onHit?: HitCallback, onBurst?: BurstCallback) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const ball = this.active[i];
      const def = WEAPONS[ball.weapon];
      ball.age += dt;
      if (def.fuse !== undefined && ball.age >= def.fuse) {
        onBurst?.(ball, ball.position);
        this.active.splice(i, 1);
        continue;
      }
      if (ball.resting) continue;
      ball.velocity.y -= def.gravity * dt;
      const distance = ball.velocity.length() * dt;
      direction.copy(ball.velocity).normalize();
      this.ray.origin = ball.position;
      this.ray.dir = direction;
      const hit = this.arena.world.castRayAndGetNormal(
        this.ray,
        distance,
        true,
        undefined,
        undefined,
        ball.owner ?? undefined,
      );
      if (hit) {
        // [fx] where it hit and which way the surface faces, for splats
        hitPoint.copy(ball.position).addScaledVector(direction, hit.timeOfImpact);
        hitNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
        if (hitNormal.lengthSq() < 0.5) hitNormal.copy(direction).negate();
        // Bombs bounce off the world but go off on contact with a player
        if (def.bounce && !this.isPlayer(hit.collider)) {
          this.bounce(ball, def.bounce);
          continue;
        }
        onHit?.(ball, hit.collider, hitPoint, hitNormal);
        if (def.splash) onBurst?.(ball, hitPoint);
      }
      if (hit || ball.age > MAX_AGE) {
        this.active.splice(i, 1);
        continue;
      }
      ball.position.addScaledVector(direction, distance);
    }
  }

  private bounce(ball: Snowball, keep: number) {
    const v = ball.velocity;
    v.addScaledVector(hitNormal, -2 * v.dot(hitNormal)).multiplyScalar(keep);
    ball.position.copy(hitPoint).addScaledVector(hitNormal, 0.05);
    if (v.length() < REST_SPEED && hitNormal.y > 0.5) {
      v.set(0, 0, 0);
      ball.resting = true;
    }
  }
}
