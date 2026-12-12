import * as THREE from 'three';
import type { WeaponId } from '../content/pickups';
import { WEAPONS } from '../content/weapons';
import type { Snowball } from '../sim/snowballs';

const MAX_PROJECTILES = 256;

/** Colour per weapon; the Snow Bomb blinks towards red as its fuse runs out. */
const COLORS: Record<WeaponId, THREE.Color> = {
  snowball: new THREE.Color(0xffffff),
  slushgun: new THREE.Color(0x9fc4d8),
  flurry: new THREE.Color(0xeef6ff),
  icicle: new THREE.Color(0xbfe6ff),
  avalanche: new THREE.Color(0xdfe9f2),
  snowbomb: new THREE.Color(0x3d5a73),
};
const FUSE_RED = new THREE.Color(0xff4630);

/** Icicle geometry points along +y. */
const POINT = new THREE.Vector3(0, 1, 0);

/** Draws every projectile in two instanced draw calls: round ones, and icicles that point where they fly. */
export class SnowballView {
  private readonly balls: THREE.InstancedMesh;
  private readonly icicles: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly direction = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.balls = this.instanced(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshLambertMaterial());
    this.icicles = this.instanced(
      new THREE.ConeGeometry(1, 1, 6),
      new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.1, emissive: 0x5aa0d0, emissiveIntensity: 0.35 }),
    );
    scene.add(this.balls, this.icicles);
  }

  /** `ahead` extrapolates positions by that many seconds, to smooth motion between simulation ticks. */
  sync(projectiles: readonly Snowball[], ahead: number) {
    let balls = 0;
    let icicles = 0;
    for (const p of projectiles) {
      const def = WEAPONS[p.weapon];
      const lead = p.resting ? 0 : ahead;
      this.position.copy(p.position).addScaledVector(p.velocity, lead);
      this.color.copy(COLORS[p.weapon]);
      if (def.fuse) {
        // Blink faster and redder as the fuse burns down
        const burnt = Math.min(1, p.age / def.fuse);
        if (Math.sin(p.age * (8 + burnt * 30)) > 0) this.color.lerp(FUSE_RED, 0.4 + burnt * 0.6);
      }
      if (p.weapon === 'icicle') {
        if (icicles >= MAX_PROJECTILES) continue;
        this.direction.copy(p.velocity).normalize();
        this.turn.setFromUnitVectors(POINT, this.direction);
        this.scale.set(def.radius, def.radius * 9, def.radius);
        this.matrix.compose(this.position, this.turn, this.scale);
        this.icicles.setMatrixAt(icicles, this.matrix);
        this.icicles.setColorAt(icicles++, this.color);
      } else {
        if (balls >= MAX_PROJECTILES) continue;
        this.turn.identity();
        this.scale.setScalar(def.radius);
        // The launcher's shell is a fat, squashed packed-snow round
        if (p.weapon === 'avalanche') this.scale.set(def.radius * 1.1, def.radius * 0.85, def.radius * 1.1);
        this.matrix.compose(this.position, this.turn, this.scale);
        this.balls.setMatrixAt(balls, this.matrix);
        this.balls.setColorAt(balls++, this.color);
      }
    }
    this.finish(this.balls, balls);
    this.finish(this.icicles, icicles);
  }

  private instanced(geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(geometry, material, MAX_PROJECTILES);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    // Allocates the per-instance colour buffer
    mesh.setColorAt(0, new THREE.Color(0xffffff));
    return mesh;
  }

  private finish(mesh: THREE.InstancedMesh, count: number) {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
