import * as THREE from 'three';
import { buildRiggedCharacter, disposeCharacter, type Look, type Rig } from './characters';
import { advancePhase, IDLE_ARM_SWAY, limbSwing, localVelocity } from './gait';
import { packScale } from '../sim/snowpack'; // [abilities]
import { ABILITY } from '../sim/abilities'; // [abilityanim]
import { approach, impactCurve, SLIDE_BLEND_RATE, slamPose, slidePose, type SlamPhase } from './abilityPose'; // [abilityanim]
import type { WeaponId } from '../content/pickups'; // [viewmodel]
import type { CharacterId } from '../content/characters'; // [viewmodel]
import { TRAPPERS, trapperHand } from './characters/trapper'; // [viewmodel]
import { buildWeaponModel } from './pickupModels'; // [viewmodel]
import { isThrown, meleePose, RECOIL, recoilCurve, THROW_TIME, throwPose } from './viewmodelMath'; // [viewmodel] [melee] meleePose

/** What the view needs from a player each frame; `RemotePlayer` provides it. */
export interface PlayerPose {
  readonly visible: boolean;
  readonly position: THREE.Vector3;
  readonly yaw: number;
  readonly crouching: boolean;
  /** [abilityanim] Penguin Belly Slide: flopped onto the belly. */
  readonly bellySliding?: boolean;
  /** [abilityanim] Bear Ground Slam: diving, or just landed. */
  readonly slamPhase?: SlamPhase;
  /** [melee] Mitten Smack: jabbing with the right arm. */
  readonly meleeing?: boolean;
  /** Frozen players are hidden until they respawn. */
  readonly frozen: boolean;
  /** [abilities] Snowman Snowpack stacks: the whole player grows with each one. */
  readonly stacks?: number;
  /** [powerups] Whiteout: drawn as a faint ice shimmer, no name tag. */
  readonly invisible?: boolean;
  /** [powerups] Brr-zerk: red glow. */
  readonly brrzerk?: boolean;
  /** [viewmodel] Weapon in their right hand; absent = Snowball. */
  readonly weapon?: WeaponId;
  /** [viewmodel] Look pitch (+ = up), to aim the held weapon. */
  readonly pitch?: number;
}

/**
 * [viewmodel] Where each character holds a weapon, in model coordinates (facing +z, right hand at -x):
 * the grip on the right arm, how far the arm is raised forward (rotation about the shoulder's x axis), and size.
 */
interface Grip {
  hand: [number, number, number];
  raise: number;
  scale: number;
}
function gripFor(character: CharacterId): Grip {
  switch (character) {
    case 'penguin':
      return { hand: [-0.62, 0.6, 0.12], raise: -0.75, scale: 0.7 };
    case 'bear':
      return { hand: [-0.92, 0.6, 0.3], raise: -0.85, scale: 0.95 };
    case 'snowman':
      // Stick arms point up and out: tip the branch forward and grip it partway along
      return { hand: [-0.8, 1.66, 0.08], raise: 0.9, scale: 0.8 };
    default: {
      return { hand: trapperHand(TRAPPERS[character].bulk), raise: -0.85, scale: 0.8 };
    }
  }
}

// [powerups] Shared by every player: one see-through ice material and one glow texture.
const GHOST = new THREE.MeshStandardMaterial({
  color: '#e4f4ff',
  roughness: 0.15,
  transparent: true,
  opacity: 0.1,
  depthWrite: false,
});
let glowTexture: THREE.Texture | null = null;
function glowMap() {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,70,40,0.9)');
  g.addColorStop(0.45, 'rgba(255,40,20,0.35)');
  g.addColorStop(1, 'rgba(255,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return (glowTexture = new THREE.CanvasTexture(canvas));
}

/** Horizontal speed at which the walk animation reaches full strength, in m/s. */
const FULL_WALK_SPEED = 6;
/** Position jumps bigger than this in one frame are respawns or teleports, not movement. */
const TELEPORT_DISTANCE = 3;
const CROUCH_SCALE = 0.65;
const LABEL_GAP = 0.45;
/** A hop per footfall, a side-to-side waddle, and a lean into the direction of travel. Stride is in gait.ts. */
const GAIT = { bounce: 0.07, roll: 0.06, lean: 0.12 };
/** The character models face +z (towards the Locker camera), but in game yaw 0 looks down -z. */
const MODEL_FACING = Math.PI;

const sameLook = (a: Look, b: Look) =>
  a.character === b.character && a.skin === b.skin && a.hat === b.hat && a.neck === b.neck;

/** Another player's character, wearing their loadout, with a name tag and idle/walk animation. */
export class PlayerView {
  readonly group = new THREE.Group();
  /** Yaw and crouch squash. */
  private readonly body = new THREE.Group();
  /** Turns the model round to look where the player looks. */
  private readonly facing = new THREE.Group();
  private readonly label: THREE.Sprite;
  private look: Look;
  private model!: THREE.Group;
  private rig!: Rig;
  private height = 1.8;

  private readonly lastPosition = new THREE.Vector3();
  private hasLastPosition = false;
  private lastTime = -1;
  /** Smoothed horizontal velocity in world space (x, z), m/s. */
  private readonly velocity = new THREE.Vector2();
  private phase = 0;
  private crouch = 1;
  /** Offsets the idle bob so players standing together don't breathe in sync. */
  private readonly idleOffset = Math.random() * 10;
  private growth = 1; // [abilities]
  // [abilityanim] Belly Slide flop (0..1), slam dive (0..1), and when the slam's landing was first seen
  private slideBlend = 0;
  private diveBlend = 0;
  private impactAt = -Infinity;
  private lastSlamPhase: SlamPhase = 'none';
  // [melee] when their Mitten Smack was first seen, to play the jab once per smack
  private meleeAt = -Infinity;
  private wasMeleeing = false;
  // [powerups] Whiteout swaps every mesh to GHOST; originals are kept to swap back.
  private ghosted = false;
  private readonly originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  /** [viewmodel] Weapon in the right hand; parented to the right arm's limb group. */
  readonly heldWeapon = new THREE.Group();
  private heldId: WeaponId | null = null;
  private heldRecoil = 99;
  private grip: Grip = gripFor('penguin');
  private readonly glow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowMap(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  );

  constructor(name: string, look: Look) {
    this.look = look;
    this.group.add(this.body);
    this.facing.rotation.y = MODEL_FACING;
    this.body.add(this.facing);

    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true }));
    this.label.scale.set(2, 0.5, 1);
    this.group.add(this.label);
    this.setName(name);
    this.glow.visible = false;
    this.group.add(this.glow);
    this.buildModel();
  }

  /** Swaps the model when the player changes character, skin or cosmetics. */
  setLook(look: Look) {
    if (sameLook(look, this.look)) return;
    this.look = look;
    const ghosted = this.ghosted; // [powerups] rebuild, then re-apply Whiteout to the new model
    this.setGhost(false);
    this.facing.remove(this.model);
    this.heldWeapon.removeFromParent(); // [viewmodel] kept across rebuilds; buildModel re-attaches it
    disposeCharacter(this.model);
    this.buildModel();
    this.setGhost(ghosted); // [powerups]
  }

  setName(name: string) {
    const canvas = document.createElement('canvas');
    // Drawn at 2x so the tag stays crisp up close
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.font = 'bold 60px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(16, 36, 56, 0.85)';
    ctx.strokeText(name, 256, 64, 496);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, 256, 64, 496);
    const material = this.label.material;
    material.map?.dispose();
    material.map = new THREE.CanvasTexture(canvas);
    material.needsUpdate = true;
  }

  update(pose: PlayerPose) {
    this.group.visible = pose.visible && !pose.frozen;
    this.group.position.copy(pose.position);
    this.body.rotation.y = pose.yaw;

    const now = performance.now() / 1000;
    const dt = this.lastTime < 0 ? 0 : Math.min(now - this.lastTime, 0.1);
    this.lastTime = now;

    // Walk velocity from how far the smoothed position moved since the last frame
    let dx = 0;
    let dz = 0;
    if (this.hasLastPosition) {
      dx = pose.position.x - this.lastPosition.x;
      dz = pose.position.z - this.lastPosition.z;
      if (Math.hypot(dx, dz) > TELEPORT_DISTANCE) dx = dz = 0;
    }
    this.lastPosition.copy(pose.position);
    this.hasLastPosition = pose.visible;
    if (dt > 0) {
      this.velocity.x = THREE.MathUtils.damp(this.velocity.x, dx / dt, 10, dt);
      this.velocity.y = THREE.MathUtils.damp(this.velocity.y, dz / dt, 10, dt);
    }

    this.phase = advancePhase(this.phase, Math.hypot(dx, dz));
    const walk = Math.min(this.velocity.length() / FULL_WALK_SPEED, 1);
    const idle = Math.sin((now + this.idleOffset) * 2.2) * (1 - walk);
    // Lean into the direction of travel, relative to where the player is looking
    const local = localVelocity(this.velocity.x, this.velocity.y, pose.yaw);
    const leanForward = THREE.MathUtils.clamp(local.forward / FULL_WALK_SPEED, -1, 1);
    const leanRight = THREE.MathUtils.clamp(local.right / FULL_WALK_SPEED, -1, 1);

    // [abilityanim] a belly slide counts as crouching, but the flop replaces the squash
    this.crouch = THREE.MathUtils.damp(this.crouch, pose.crouching && !pose.bellySliding ? CROUCH_SCALE : 1, 18, dt || 1);
    this.body.scale.y = this.crouch;
    this.label.position.y = this.height * this.crouch + LABEL_GAP;

    const model = this.model;
    // Two hops per cycle, one per footfall. The model faces +z: +x rotation tips it forward,
    // +z rotation tips it to its right.
    model.position.y = Math.abs(Math.cos(this.phase)) * GAIT.bounce * walk;
    model.rotation.z = Math.sin(this.phase) * GAIT.roll * walk + GAIT.lean * 0.5 * leanRight;
    model.rotation.x = GAIT.lean * leanForward;
    model.scale.set(1 - idle * 0.015, 1 + idle * 0.025, 1 - idle * 0.015);
    this.swingLimbs(walk, idle);
    this.setHeldWeapon(pose.weapon ?? 'snowball'); // [viewmodel]
    this.poseHeld(dt, pose.pitch ?? 0); // [viewmodel]
    this.abilityPose(pose, now, dt); // [abilityanim]
    this.meleeJab(pose, now); // [melee]

    // [abilities] Snowpack growth, eased; scales about the feet, name tag included
    this.growth = THREE.MathUtils.damp(this.growth, packScale(pose.stacks ?? 0), 8, dt || 1);
    this.group.scale.setScalar(this.growth);

    // [powerups]
    this.setGhost(!!pose.invisible);
    this.label.visible = !pose.invisible;
    this.glow.visible = !!pose.brrzerk && !pose.invisible;
    if (this.glow.visible) {
      const pulse = 1 + Math.sin(now * 6) * 0.08;
      this.glow.scale.setScalar(this.height * 1.6 * pulse);
      this.glow.position.y = this.height * 0.5;
    }
  }

  /** [powerups] Whiteout on or off. */
  private setGhost(on: boolean) {
    if (on === this.ghosted) return;
    this.ghosted = on;
    if (on) {
      this.model.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        this.originals.set(o, o.material);
        o.material = GHOST;
      });
    } else {
      for (const [mesh, material] of this.originals) mesh.material = material;
      this.originals.clear();
    }
  }

  /**
   * [abilityanim] Belly Slide and Ground Slam, layered over the walk: the more the ability pose is in,
   * the less of the walk shows. Runs after swingLimbs, so it has the last word on the model and limbs.
   */
  private abilityPose(pose: PlayerPose, now: number, dt: number) {
    const phase = pose.slamPhase ?? 'none';
    if (phase === 'impact' && this.lastSlamPhase !== 'impact') this.impactAt = now;
    this.lastSlamPhase = phase;
    this.slideBlend = approach(this.slideBlend, pose.bellySliding ? 1 : 0, SLIDE_BLEND_RATE, dt);
    // The dive pose snaps in fast (a dive is short) and holds through the landing
    this.diveBlend = approach(this.diveBlend, phase === 'none' ? 0 : 1, phase === 'dive' ? 30 : 8, dt);
    const impact = impactCurve(now - this.impactAt, ABILITY.slam.impactTime + 0.05);

    let p;
    let weight;
    if (this.slideBlend > 0.002) {
      p = slidePose(this.slideBlend, this.height, now);
      weight = this.slideBlend;
    } else if (this.diveBlend > 0.002 || impact > 0) {
      p = slamPose(this.diveBlend, impact);
      weight = Math.max(this.diveBlend, impact);
    } else {
      this.model.position.z = 0;
      return;
    }
    const keep = 1 - weight;
    const model = this.model;
    model.rotation.x = model.rotation.x * keep + p.pitch;
    model.rotation.z = model.rotation.z * keep + p.roll;
    model.position.y = model.position.y * keep + p.lift;
    model.position.z = p.forward;
    model.scale.y *= p.squash;
    const widen = 1 + (1 - p.squash) * 0.6;
    model.scale.x *= widen;
    model.scale.z *= widen;
    for (const { joint, side } of this.rig.arms) {
      joint.rotation.x = joint.rotation.x * keep + p.armX;
      joint.rotation.z = joint.rotation.z * keep + side * p.armSpread;
    }
    for (const { joint } of this.rig.legs) joint.rotation.x = joint.rotation.x * keep + p.legX;
  }

  /**
   * [melee] Mitten Smack: the right arm jabs straight out, the shoulder twists into it and the body lunges a step.
   * Runs last, on top of the held-weapon and ability poses.
   */
  private meleeJab(pose: PlayerPose, now: number) {
    const meleeing = !!pose.meleeing;
    if (meleeing && !this.wasMeleeing) this.meleeAt = now;
    this.wasMeleeing = meleeing;
    const jab = meleePose(now - this.meleeAt).jab;
    this.model.rotation.y = 0.4 * jab; // right shoulder (-x) forward
    if (jab <= 0) return;
    this.model.position.z += 0.18 * jab;
    const arm = this.rig.arms.find((a) => a.side === -1);
    if (!arm) return;
    const lean = Math.sign(this.grip.raise) || -1;
    const out = lean * 0.8 * jab;
    arm.joint.rotation.x += out;
    arm.joint.rotation.z = 0;
    this.heldWeapon.rotation.x -= out * 0.6; // keep the weapon from pointing at the ground
  }

  /** Legs and arms swing with the walk phase; arms sway out with the idle breathing. */
  private swingLimbs(walk: number, idle: number) {
    for (const { joint, side } of this.rig.legs) joint.rotation.x = limbSwing('leg', side, this.phase, walk);
    for (const { joint, side } of this.rig.arms) {
      joint.rotation.x = limbSwing('arm', side, this.phase, walk);
      joint.rotation.z = side * IDLE_ARM_SWAY * idle;
    }
  }

  /** [viewmodel] Puts a weapon in their right hand; no-op if it's already there. */
  setHeldWeapon(id: WeaponId) {
    if (id === this.heldId) return;
    this.heldId = id;
    for (const old of [...this.heldWeapon.children]) {
      this.heldWeapon.remove(old);
      old.traverse((o) => {
        if (o instanceof THREE.Mesh) this.originals.delete(o);
      });
      disposeCharacter(old);
    }
    const model = buildWeaponModel(id);
    model.rotation.y = Math.PI; // weapon models point -z; characters face +z
    this.heldWeapon.add(model);
    // Whiteout on: the new weapon is see-through too
    if (this.ghosted) {
      model.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        this.originals.set(o, o.material);
        o.material = GHOST;
      });
    }
  }

  /** [viewmodel] Their throw went off: kick the held weapon (or swing the throwing arm). */
  recoilHeld() {
    this.heldRecoil = 0;
  }

  /** [viewmodel] Right arm raised to hold the weapon out front, aimed with their look; recoil and throw swing. */
  private poseHeld(dt: number, pitch: number) {
    const arm = this.rig.arms.find((a) => a.side === -1);
    if (!arm || !this.heldId) return;
    this.heldRecoil += dt;
    const id = this.heldId;
    const r = recoilCurve(this.heldRecoil, RECOIL[id].recover);
    const throwing = isThrown(id) && this.heldRecoil < THROW_TIME;
    const th = throwing ? throwPose(this.heldRecoil) : { reach: 0, lift: 0, ball: true };
    // Keep a little of the walk swing so the arm doesn't look bolted on
    const swing = arm.joint.rotation.x * 0.25;
    const lean = Math.sign(this.grip.raise) || -1;
    arm.joint.rotation.x = this.grip.raise + swing + lean * (th.reach * 0.7 + th.lift * 0.4) + lean * r * 0.12;
    arm.joint.rotation.z = 0;
    // Weapon level with the look direction, whatever the arm is doing; muzzle kicks up with recoil
    this.heldWeapon.rotation.x = -arm.joint.rotation.x - pitch * 0.8 - r * RECOIL[id].rise * 1.5;
    this.heldWeapon.children[0].visible = th.ball;
  }

  private buildModel() {
    const { root, rig } = buildRiggedCharacter(this.look);
    this.model = root;
    this.rig = rig;
    // [viewmodel] held weapon on the right hand
    this.grip = gripFor(this.look.character);
    const hand = rig.arms.find((a) => a.side === -1)?.joint.children[0] ?? root;
    hand.add(this.heldWeapon);
    this.heldWeapon.position.set(...this.grip.hand);
    this.heldWeapon.scale.setScalar(this.grip.scale);
    // Measure before attaching: once attached, setFromObject measures in world space, so the
    // tag would end up offset by wherever the player happened to be standing.
    this.height = new THREE.Box3().setFromObject(root).max.y || 1.8;
    this.facing.add(root);
    this.label.position.y = this.height * this.crouch + LABEL_GAP;
  }
}
