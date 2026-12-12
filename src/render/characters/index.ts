import * as THREE from 'three';
import { getCharacter, getSkin, type CharacterId, type Skin } from '../../content/characters';
import type { Anchor, Built, Limb, Rig, V3 } from './parts';
import { buildPenguin } from './penguin';
import { buildBear } from './bear';
import { buildSnowman } from './snowman';
import { buildTrapper, TRAPPERS } from './trapper';
import { buildHat, buildNeck } from './wearables';
import { buildBoot, buildJacket } from './streetwear';
import { buildKnit } from './knit';
import { buildFurCoat } from './furcoat';

export interface Look {
  character: CharacterId;
  skin: string;
  hat: string;
  neck: string;
  jacket: string;
  boots: string;
}

const BUILDERS: Record<CharacterId, (s: Skin) => Built> = {
  penguin: buildPenguin,
  bear: buildBear,
  snowman: buildSnowman,
  flint: (s) => buildTrapper(s, TRAPPERS.flint),
  pelt: (s) => buildTrapper(s, TRAPPERS.pelt),
  ridge: (s) => buildTrapper(s, TRAPPERS.ridge),
};

function attach(root: THREE.Object3D, item: THREE.Group | null, at: Anchor) {
  if (!item) return;
  item.position.set(...at.pos);
  item.scale.setScalar(at.w);
  root.add(item);
}

/** A complete character model wearing the given skin and cosmetics, facing +z, with its limb joints. */
export function buildRiggedCharacter(look: Look): { root: THREE.Group; rig: Rig } {
  const skin = getSkin(getCharacter(look.character), look.skin);
  const built = BUILDERS[look.character](skin);
  attach(built.root, buildHat(look.hat), built.head);
  const armFor = (side: number) => limbGroup(built.rig.arms, side);
  const jacket =
    look.jacket === 'knit'
      ? buildKnit(built.torso, armFor)
      : look.jacket === 'furcoat'
        ? buildFurCoat(built.torso, armFor)
        : buildJacket(look.jacket, built.torso, armFor);
  // Over a jacket, neck items sit wider and further forward so the collar doesn't swallow them
  const [nx, ny, nz] = built.neck.pos;
  const neck = jacket ? { pos: [nx, ny, nz + 0.08] as V3, w: built.neck.w * 1.15 } : built.neck;
  attach(built.root, buildNeck(look.neck), neck);
  if (jacket) built.root.add(jacket);
  // Boots go on the legs so they walk; the snowman has none, so its boots sit on the body
  for (const side of [-1, 1]) {
    const [x, y, z] = built.feet.pos;
    attach(limbGroup(built.rig.legs, side) ?? built.root, buildBoot(look.boots), { pos: [side * x, y, z], w: built.feet.w });
  }
  return { root: built.root, rig: built.rig };
}

/** The group a limb is built in (model coordinates), for the limb on that side (+x = 1). */
function limbGroup(limbs: Limb[], side: number): THREE.Object3D | undefined {
  return limbs.find((l) => l.side === side)?.joint.children[0];
}

/** A complete character model wearing the given skin and cosmetics, facing +z (towards a menu camera). */
export function buildCharacter(look: Look): THREE.Group {
  return buildRiggedCharacter(look).root;
}

/** Free a model's geometry. Materials are shared and stay alive. */
export function disposeCharacter(model: THREE.Object3D) {
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}

export type { Limb, Rig } from './parts';
