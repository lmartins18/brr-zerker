// Weapon bar: one slot per weapon (keys 1–6), owned ones lit, the current one raised, ammo underneath.

import { WEAPON_ORDER, WEAPONS } from '../content/weapons';
import type { Arsenal } from '../sim/arsenal';
import './weaponBar.css';

const SHORT: Record<string, string> = {
  snowball: 'Ball',
  slushgun: 'Slush',
  flurry: 'Flurry',
  icicle: 'Icicle',
  avalanche: 'Aval.',
  snowbomb: 'Bomb',
};

export class WeaponBar {
  private readonly root = document.createElement('div');
  private readonly slots: { el: HTMLElement; ammo: HTMLElement }[] = [];
  private shown = '';

  constructor(parent: HTMLElement = document.querySelector<HTMLElement>('#hud') ?? document.body) {
    this.root.id = 'weapon-bar';
    WEAPON_ORDER.forEach((id, i) => {
      const el = document.createElement('div');
      el.className = 'weapon-slot';
      el.title = WEAPONS[id].name;
      const key = document.createElement('span');
      key.className = 'weapon-key';
      key.textContent = String(i + 1);
      const name = document.createElement('span');
      name.className = 'weapon-name';
      name.textContent = SHORT[id];
      const ammo = document.createElement('span');
      ammo.className = 'weapon-ammo';
      el.append(key, name, ammo);
      this.root.append(el);
      this.slots.push({ el, ammo });
    });
    parent.append(this.root);
  }

  /** Cheap to call every frame: only touches the DOM when something changed. */
  update(arsenal: Arsenal) {
    const state = WEAPON_ORDER.map((id) => `${arsenal.ammo.get(id) ?? 0}`).join() + arsenal.current;
    if (state === this.shown) return;
    this.shown = state;
    WEAPON_ORDER.forEach((id, i) => {
      const { el, ammo } = this.slots[i];
      const owned = arsenal.owns(id);
      el.classList.toggle('owned', owned);
      el.classList.toggle('current', id === arsenal.current);
      const left = arsenal.ammo.get(id) ?? 0;
      ammo.textContent = id === 'snowball' ? '∞' : owned ? String(left) : '';
      el.classList.toggle('low', owned && id !== 'snowball' && left <= Math.ceil(WEAPONS[id].ammo / 4));
    });
  }
}
