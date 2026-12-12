// Cosmetic slots shared across characters (SPEC §10).
// Everything is free for now; unlocks come with progression.

export interface CosmeticItem {
  id: string;
  name: string;
}

export type Slot = 'hat' | 'neck' | 'jacket' | 'boots';

const NONE: CosmeticItem = { id: 'none', name: 'None' };

export const COSMETICS: Record<Slot, CosmeticItem[]> = {
  hat: [
    NONE,
    { id: 'fitted', name: 'Fitted' },
    { id: 'beanie', name: 'Beanie' },
    { id: 'ushanka', name: 'Ushanka' },
    { id: 'goggles', name: 'Goggles' },
    { id: 'viking', name: 'Viking' },
  ],
  neck: [
    NONE,
    { id: 'scarf', name: 'Scarf' },
    { id: 'teeth', name: 'Fangs' },
    { id: 'chain', name: 'Chain' },
  ],
  jacket: [
    NONE,
    { id: 'bubble', name: 'Bubble' },
    { id: 'bubble-red', name: 'Red' },
    { id: 'bubble-gold', name: 'Gold' },
    { id: 'knit', name: 'Loud knit' },
    { id: 'furcoat', name: 'Fur coat' },
  ],
  boots: [
    NONE,
    { id: 'wheats', name: 'Wheats' },
    { id: 'blacks', name: 'Blacks' },
  ],
};

export const SLOTS = Object.keys(COSMETICS) as Slot[];

/** The item id if it exists in that slot, else 'none'. */
export function cosmeticId(slot: Slot, id: unknown): string {
  return COSMETICS[slot].find((item) => item.id === id)?.id ?? 'none';
}
