import { CHARACTERS, type CharacterId } from '../content/characters';
import { SLOTS, cosmeticId, type Slot } from '../content/cosmetics';

const KEY = 'brr-zerker:loadout';
const VERSION = 2; // bumped: 3D roster and new cosmetics

export interface Loadout extends Record<Slot, string> {
  character: CharacterId;
  skins: Record<CharacterId, string>; // chosen skin per character
}

function defaults(): Loadout {
  return {
    character: 'penguin',
    skins: Object.fromEntries(CHARACTERS.map((c) => [c.id, c.skins[0].id])) as Record<CharacterId, string>,
    hat: 'none',
    neck: 'none',
    jacket: 'none',
    boots: 'none',
  };
}

// Drop anything that no longer exists so old saves never break the menu.
function clean(raw: Partial<Loadout>): Loadout {
  const out = defaults();
  if (CHARACTERS.some((c) => c.id === raw.character)) out.character = raw.character!;
  for (const c of CHARACTERS) {
    const skin = raw.skins?.[c.id];
    if (c.skins.some((s) => s.id === skin)) out.skins[c.id] = skin!;
  }
  for (const slot of SLOTS) out[slot] = cosmeticId(slot, raw[slot]);
  return out;
}

export function loadLoadout(): Loadout {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    return saved?.v === VERSION ? clean(saved.data) : defaults();
  } catch {
    return defaults();
  }
}

export function saveLoadout(loadout: Loadout) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, data: loadout }));
  } catch {
    /* storage blocked: loadout lasts for this session only */
  }
}
