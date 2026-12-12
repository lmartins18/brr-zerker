import type { Look } from '../render/characters';
import type { Loadout } from '../ui/loadout';
import { CHARACTERS } from './characters';
import { cosmeticId } from './cosmetics';

/** What other players need to draw you: the active character from your loadout. */
export function lookFromLoadout(l: Loadout): Look {
  return { character: l.character, skin: l.skins[l.character], hat: l.hat, neck: l.neck, jacket: l.jacket, boots: l.boots };
}

/** Validates a look received from another player, falling back to defaults for anything unknown. */
export function parseLook(raw: unknown): Look {
  const look = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Look, unknown>>;
  const character = CHARACTERS.find((c) => c.id === look.character) ?? CHARACTERS[0];
  const skin = character.skins.find((s) => s.id === look.skin) ?? character.skins[0];
  return {
    character: character.id,
    skin: skin.id,
    hat: cosmeticId('hat', look.hat),
    neck: cosmeticId('neck', look.neck),
    jacket: cosmeticId('jacket', look.jacket),
    boots: cosmeticId('boots', look.boots),
  };
}
