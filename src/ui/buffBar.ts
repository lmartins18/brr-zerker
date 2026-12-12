// [powerups] Armor bar under the health bar, and a timer chip for each active power-up.

import './buffBar.css';
import type { BuffTimer } from '../sim/buffs';
import { COMBAT } from '../sim/combat';

export class BuffBar {
  private readonly armor = document.createElement('div');
  private readonly armorFill = document.createElement('div');
  private readonly chips = document.createElement('div');
  private shownArmor = -1;
  private shownChips = '';

  constructor(root = document.querySelector<HTMLElement>('#hud')!) {
    this.armor.id = 'armor';
    this.armor.hidden = true;
    this.armorFill.className = 'armor-fill';
    this.armor.append(this.armorFill);
    this.chips.id = 'buffs';
    root.append(this.armor, this.chips);
  }

  update(armor: number, timers: BuffTimer[]) {
    const shown = Math.round(armor);
    if (shown !== this.shownArmor) {
      this.shownArmor = shown;
      this.armor.hidden = shown <= 0;
      this.armor.dataset.value = String(shown);
      this.armorFill.style.width = `${(Math.min(shown, COMBAT.maxArmor) / COMBAT.maxArmor) * 100}%`;
    }
    // Rebuild chips only when a whole second ticks over
    const key = timers.map((t) => `${t.id}:${Math.ceil(t.left)}`).join('|');
    if (key === this.shownChips) return;
    this.shownChips = key;
    this.chips.replaceChildren(
      ...timers.map((t) => {
        const chip = document.createElement('div');
        chip.className = `buff buff-${t.id}`;
        chip.textContent = `${t.name} ${Math.ceil(t.left)}`;
        chip.style.setProperty('--left', String(t.fraction));
        chip.classList.toggle('ending', t.left <= 3);
        return chip;
      }),
    );
  }
}
