// [viewmodel] The weapon in your own hand, bottom right of the first-person view.
// Drawn in its own scene after the world with the depth buffer cleared, so it never clips into walls.

import * as THREE from 'three';
import type { WeaponId } from '../content/pickups';
import { getCharacter, getSkin } from '../content/characters';
import type { Look } from './characters';
import { mat } from './characters/parts';
import { TRAPPERS } from './characters/trapper';
import { advancePhase } from './gait';
import { buildWeaponModel } from './pickupModels';
import {
  angleDelta,
  isThrown,
  MELEE_TIME, // [melee]
  meleePose, // [melee]
  RECOIL,
  recoilCurve,
  swayTarget,
  SWITCH_TIME,
  switchPose,
  THROW_TIME,
  throwPose,
  walkBob,
} from './viewmodelMath';

type V3 = [number, number, number];

/** How each weapon sits in the hand: offset of the model from the grip, and its scale. */
const HOLD: Record<WeaponId, { pos: V3; scale: number }> = {
  snowball: { pos: [0, 0.06, -0.03], scale: 0.6 },
  slushgun: { pos: [0, 0.1, -0.02], scale: 0.62 },
  flurry: { pos: [0, 0.11, -0.04], scale: 0.58 },
  icicle: { pos: [0, 0.08, -0.04], scale: 0.6 },
  avalanche: { pos: [0.01, 0.12, 0.02], scale: 0.6 },
  snowbomb: { pos: [0, 0.1, -0.02], scale: 0.62 },
};

/** [hands] Weapons held with both hands: the free hand cups the barrel from below. */
const TWO_HANDED = new Set<WeaponId>(['slushgun', 'flurry', 'icicle', 'avalanche']);
/** [hands] Which way each forearm runs from the wrist, back and off the bottom of the screen. */
const RIGHT_ARM = new THREE.Vector3(0.32, -0.5, 0.8).normalize();
const LEFT_ARM = new THREE.Vector3(-0.55, -0.5, 0.67).normalize();

/** Vertical field of view for the weapon: narrower than the wide world view, so it isn't stretched. */
const FOV = 55;
/** Horizontal speed at which the walk bob is at full strength, m/s. */
const FULL_BOB_SPEED = 7;

export interface ViewmodelFrame {
  weapon: WeaponId;
  /** Horizontal speed, m/s. */
  speed: number;
  grounded: boolean;
  yaw: number;
  pitch: number;
}

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 10);
  /** Hidden in menus and while frozen. */
  visible = false;
  /** Bottom-right anchor; moves with the screen shape. */
  private readonly anchor = new THREE.Group();
  /** Bob, sway, recoil and switch. */
  private readonly holder = new THREE.Group();
  private readonly hand = new THREE.Group();
  private readonly models = new Map<WeaponId, THREE.Group>();
  /** [melee] The free (left) mitten that jabs for a Mitten Smack, in camera space; hidden between smacks. */
  private readonly fist = new THREE.Group();
  private readonly fistRest = new THREE.Vector3();
  private readonly fistOut = new THREE.Vector3();
  private meleeT = 99;
  // Own materials (not the shared `mat` cache): their colours change with the player's look
  private readonly sleeve = new THREE.MeshStandardMaterial({ color: '#3b6fa0', roughness: 0.85 });
  private readonly mitten = new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.9, flatShading: true });
  /** [hands] Trappers have bare hands with fingers; everyone else wears mittens. */
  private readonly skin = new THREE.MeshStandardMaterial({ color: '#c48d68', roughness: 0.7 });
  private readonly bare: THREE.Object3D[] = [];
  private readonly mittens: THREE.Object3D[] = [];
  /** [hands] The free hand under the barrel of two-handed weapons, and where it goes on each one. */
  private readonly support = new THREE.Group();
  private readonly supportAt = new Map<WeaponId, THREE.Vector3>();

  private shown: WeaponId = 'snowball';
  private pending: WeaponId = 'snowball';
  private switchT = SWITCH_TIME;
  private fireT = 99;
  private throwT = 99;
  private fired: WeaponId = 'snowball';
  private phase = 0;
  private walk = 0;
  private readonly sway = new THREE.Vector2();
  private lastYaw = NaN;
  private lastPitch = 0;
  private aspect = 0;
  private small = false;

  constructor() {
    this.scene.add(new THREE.HemisphereLight('#f2f8ff', '#8295ab', 2.3));
    const sun = new THREE.DirectionalLight('#ffffff', 2.4);
    sun.position.set(0.6, 1, 0.8);
    this.scene.add(sun);
    this.scene.add(this.anchor);
    this.anchor.add(this.holder);
    this.holder.add(this.hand);
    this.holder.add(this.support); // [hands]
    this.buildHand();
    this.buildFist(); // [melee]
    this.show('snowball');
  }

  /** Sleeve and mitten colours from the player's character. */
  setLook(look: Look) {
    const skin = getSkin(getCharacter(look.character), look.skin);
    this.sleeve.color.set(skin.body);
    this.mitten.color.set(skin.accent);
    // [hands] Trappers show bare skin; the animals keep their mittens
    const trapper = look.character in TRAPPERS ? TRAPPERS[look.character as keyof typeof TRAPPERS] : null;
    if (trapper) this.skin.color.set(trapper.tone);
    for (const o of this.bare) o.visible = !!trapper;
    for (const o of this.mittens) o.visible = !trapper;
  }

  /** A shot went off (called from the fixed-rate loop). */
  fire(weapon: WeaponId) {
    this.fired = weapon;
    this.fireT = 0;
    if (isThrown(weapon)) this.throwT = 0;
  }

  /** [melee] A Mitten Smack went off (called from the fixed-rate loop). */
  melee() {
    this.meleeT = 0;
  }

  /** [melee] True while the fist is out far enough to land (for the snow puff timing). */
  get meleeActive() {
    return this.meleeT < MELEE_TIME;
  }

  update(dt: number, f: ViewmodelFrame, aspect: number, small: boolean) {
    if (aspect !== this.aspect || small !== this.small) this.layout(aspect, small);

    // Switch: lower the old weapon, raise the new one
    if (f.weapon !== this.pending) {
      this.pending = f.weapon;
      // Switching back mid-lower just raises the one in hand again
      this.switchT = f.weapon === this.shown && this.switchT < SWITCH_TIME / 2 ? SWITCH_TIME - this.switchT : 0;
    }
    this.switchT += dt;
    const sw = switchPose(this.switchT);
    if (sw.showNew && this.shown !== this.pending) this.show(this.pending);

    // Walk bob, synced to how fast we move on the ground
    const speed = f.grounded ? f.speed : 0;
    this.walk = THREE.MathUtils.damp(this.walk, Math.min(speed / FULL_BOB_SPEED, 1), 8, dt);
    this.phase = advancePhase(this.phase, speed * dt, 2.4);
    const bob = walkBob(this.phase, this.walk);

    // Sway: trails behind mouse look
    if (Number.isNaN(this.lastYaw) || dt <= 0) {
      this.lastYaw = f.yaw;
      this.lastPitch = f.pitch;
    }
    const rate = dt > 0 ? 1 / dt : 0;
    const target = swayTarget(angleDelta(this.lastYaw, f.yaw) * rate, (f.pitch - this.lastPitch) * rate);
    this.lastYaw = f.yaw;
    this.lastPitch = f.pitch;
    this.sway.x = THREE.MathUtils.damp(this.sway.x, target.x, 10, dt);
    this.sway.y = THREE.MathUtils.damp(this.sway.y, target.y, 10, dt);

    // Recoil, sized by weapon
    this.fireT += dt;
    const profile = RECOIL[this.fired];
    const r = recoilCurve(this.fireT, profile.recover);
    const jitter = profile.jitter * r;

    // Throw swing for the Snowball and Snow Bomb
    this.throwT += dt;
    const thrown = this.throwT < THROW_TIME && isThrown(this.shown);
    const th = thrown ? throwPose(this.throwT) : { reach: 0, lift: 0, ball: true };
    const model = this.models.get(this.shown);
    if (model) model.visible = th.ball;

    // [melee] Mitten Smack: the weapon dips down and aside while the free mitten jabs at the crosshair
    this.meleeT += dt;
    const m = meleePose(this.meleeT);

    const h = this.holder;
    h.position.set(
      bob.x + this.sway.x + (Math.random() - 0.5) * jitter - th.reach * 0.05 + m.dip * 0.12,
      bob.y + this.sway.y + (Math.random() - 0.5) * jitter - sw.lower * 0.32 + th.lift * 0.09 - m.dip * 0.24,
      profile.kick * r * (thrown ? 0 : 1) - th.reach * 0.2,
    );
    h.rotation.set(
      profile.rise * r * (thrown ? 0 : 1) - sw.lower * 0.7 + th.lift * 0.5 - th.reach * 0.25 - m.dip * 0.45,
      this.sway.x * 2,
      -sw.lower * 0.3 + th.reach * 0.35 - m.dip * 0.55,
    );
    this.fist.visible = m.jab > 0.001;
    // [hands] The free hand leaves the barrel to throw the smack, and isn't needed for a throw
    this.support.visible = TWO_HANDED.has(this.shown) && !this.fist.visible && !thrown && sw.lower < 0.5;
    if (this.fist.visible) {
      this.fist.position.lerpVectors(this.fistRest, this.fistOut, m.jab);
      this.fist.position.x += bob.x + this.sway.x;
      this.fist.position.y += bob.y + this.sway.y;
      // Knuckles lead, with a little twist into the punch
      this.fist.rotation.set(0.25 - m.jab * 0.15, 0.3 * (1 - m.jab), -0.35 * m.jab);
    }
  }

  /** Draw over the world: call after rendering the main scene. */
  render(renderer: THREE.WebGLRenderer) {
    if (!this.visible) return;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
  }

  /** Anchor the hand bottom right, whatever the screen shape; smaller on phones. */
  private layout(aspect: number, small: boolean) {
    this.aspect = aspect;
    this.small = small;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const depth = 0.6;
    const halfH = depth * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const halfW = halfH * aspect;
    // Phones: smaller and lower, peeking up under the touch buttons rather than covering Fire
    const scale = small ? 0.38 : 0.52;
    // Keep it in from the right edge on narrow screens, and off the middle on wide ones
    this.anchor.position.set(Math.min(halfW * 0.5, 0.3), -halfH * (small ? 0.8 : 0.6), -depth);
    this.anchor.scale.setScalar(scale);
    // Muzzle angled a touch in towards the crosshair
    this.anchor.rotation.set(0.04, 0.1, 0);
    // [melee] The fist waits below the bottom-left of the view and jabs to just under the crosshair
    const fistDepth = 0.58;
    const fh = fistDepth * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.fistRest.set(-Math.min(fh * aspect * 0.6, 0.4), -fh * 1.45, -fistDepth + 0.2);
    this.fistOut.set(-0.05, -fh * 0.3, -fistDepth);
    this.fist.scale.setScalar(small ? 0.78 : 0.9);
  }

  private show(id: WeaponId) {
    for (const [key, m] of this.models) m.visible = key === id;
    let model = this.models.get(id);
    if (!model) {
      model = buildWeaponModel(id);
      model.traverse((o) => {
        if (o instanceof THREE.Mesh) o.frustumCulled = false;
      });
      const hold = HOLD[id];
      model.position.set(...hold.pos);
      model.scale.setScalar(hold.scale);
      // [hands] Cup the barrel from below, a little over halfway to the muzzle (models point down -z)
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      this.supportAt.set(id, new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y - 0.01, THREE.MathUtils.lerp(0, box.min.z, 0.6)));
      this.models.set(id, model);
      this.holder.add(model);
    }
    model.visible = true;
    this.shown = id;
    const at = this.supportAt.get(id); // [hands]
    if (at) this.support.position.copy(at);
  }

  /** [melee] The free mitten for a Mitten Smack: packed with snow on the knuckles, sleeve trailing off bottom left. */
  private buildFist() {
    const fist = this.fist;
    const mitten = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), this.mitten);
    mitten.scale.set(1, 0.85, 1.2);
    fist.add(mitten);
    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), this.mitten);
    thumb.position.set(0.06, 0.03, -0.01);
    fist.add(thumb);
    // Snow packed onto the knuckles
    const snow = mat('#f4f9ff', { flat: true });
    for (const [x, y, z, r] of [
      [0, 0.035, -0.075, 0.034],
      [-0.035, 0.02, -0.07, 0.028],
      [0.032, 0.03, -0.068, 0.03],
      [0.005, 0.06, -0.035, 0.026],
      [-0.03, 0.055, -0.01, 0.02],
    ] as const) {
      const clump = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), snow);
      clump.position.set(x, y, z);
      fist.add(clump);
    }
    // The forearm runs from the wrist back, down and left, off the bottom-left corner of the view
    const along = new THREE.Vector3(-0.45, -0.55, 0.7).normalize();
    const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), along);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.066, 0.05, 12), mat('#f2e6d0', { flat: true }));
    cuff.quaternion.copy(tilt);
    cuff.position.copy(along).multiplyScalar(0.085);
    fist.add(cuff);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.08, 0.5, 12), this.sleeve);
    sleeve.quaternion.copy(tilt);
    sleeve.position.copy(along).multiplyScalar(0.36);
    fist.add(sleeve);
    fist.traverse((o) => {
      if (o instanceof THREE.Mesh) o.frustumCulled = false;
    });
    fist.visible = false;
    this.scene.add(fist);
  }

  /** [hands] A hand: a mitten, or a bare hand whose fingers wrap the grip. `side` 1 = right hand. */
  private buildGrip(parent: THREE.Object3D, side: number) {
    const mitten = new THREE.Group();
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), this.mitten);
    m.scale.set(1, 0.85, 1.25);
    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), this.mitten);
    thumb.position.set(-side * 0.05, 0.03, -0.02);
    mitten.add(m, thumb);

    const bare = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), this.skin);
    palm.scale.set(0.95, 0.8, 1.15);
    bare.add(palm);
    // Four fingers curled up and over the grip, knuckles out
    for (let i = 0; i < 4; i++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.04, 4, 6), this.skin);
      finger.position.set(-side * 0.03, 0.025, -0.03 + i * 0.022);
      finger.rotation.set(0, 0, side * 1.1);
      bare.add(finger);
    }
    const bareThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.04, 4, 6), this.skin);
    bareThumb.position.set(side * 0.035, 0.03, -0.035);
    bareThumb.rotation.set(-0.9, 0, -side * 0.4);
    bare.add(bareThumb);
    bare.visible = false;

    this.mittens.push(mitten);
    this.bare.push(bare);
    parent.add(mitten, bare);
  }

  /** [hands] Cuff and sleeve running from the wrist along `along`, long enough to leave the screen. */
  private buildArm(parent: THREE.Object3D, along: THREE.Vector3) {
    const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), along);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.05, 12), mat('#f2e6d0', { flat: true }));
    cuff.quaternion.copy(tilt);
    cuff.position.copy(along).multiplyScalar(0.07);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.095, 0.9, 12), this.sleeve);
    sleeve.quaternion.copy(tilt);
    sleeve.position.copy(along).multiplyScalar(0.53);
    parent.add(cuff, sleeve);
  }

  /** A hand gripping the weapon from below, its arm running off the bottom right of the screen. */
  private buildHand() {
    this.buildGrip(this.hand, 1);
    this.buildArm(this.hand, RIGHT_ARM);
    // [hands] The free hand, shown under the barrel of two-handed weapons
    const palmUp = new THREE.Group();
    palmUp.rotation.z = 0.35; // turned in to cradle the barrel
    this.support.add(palmUp);
    this.buildGrip(palmUp, -1);
    this.buildArm(this.support, LEFT_ARM);
    this.support.visible = false;
    for (const g of [this.hand, this.support]) {
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) o.frustumCulled = false;
      });
    }
  }
}
