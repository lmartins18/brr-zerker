// Character data (SPEC §6). Stats are starting values for tuning.

export type CharacterId = 'penguin' | 'bear' | 'snowman' | 'flint' | 'pelt' | 'ridge';

/** Colours a model uses. What each slot paints is up to the model (see render/characters). */
export interface Skin {
  id: string;
  name: string;
  body: string; // main colour: feathers, fur, snow or coat
  belly: string; // secondary: belly, snout, coal, shirt
  accent: string; // details: beak, straps, carrot, boots
}

export interface Character {
  id: CharacterId;
  name: string;
  role: string;
  health: number;
  speed: number; // multiplier on base run speed
  size: 1 | 2 | 3; // hitbox: small / medium / large
  ability: { name: string; kind: 'Active' | 'Passive'; text: string };
  skins: Skin[];
}

export const CHARACTERS: Character[] = [
  {
    id: 'penguin',
    name: 'Penguin',
    role: 'Agile skirmisher',
    health: 90,
    speed: 1.1,
    size: 1,
    ability: { name: 'Belly Slide', kind: 'Active', text: 'Slide fast and low. Throw while sliding.' },
    skins: [
      { id: 'classic', name: 'Classic', body: '#1f2933', belly: '#eef1f4', accent: '#e8a33a' },
      { id: 'emperor', name: 'Emperor', body: '#18222c', belly: '#f6ead0', accent: '#f2b632' },
      { id: 'raider', name: 'Raider', body: '#2a2f3a', belly: '#c9ccd2', accent: '#d0542c' },
    ],
  },
  {
    id: 'bear',
    name: 'Polar Bear',
    role: 'Tank / area control',
    health: 120,
    speed: 0.9,
    size: 3,
    ability: { name: 'Ground Slam', kind: 'Active', text: 'Slam down from the air to blast nearby foes.' },
    skins: [
      { id: 'polar', name: 'Polar', body: '#efebe1', belly: '#faf7f0', accent: '#4e3323' },
      { id: 'grizzly', name: 'Grizzly', body: '#7a5034', belly: '#b08560', accent: '#2e1d12' },
      { id: 'glacier', name: 'Glacier', body: '#cfe2ee', belly: '#eef6fb', accent: '#34506a' },
    ],
  },
  {
    id: 'snowman',
    name: 'Snowman',
    role: 'Bruiser that feeds on hits',
    health: 100,
    speed: 1,
    size: 2,
    ability: { name: 'Pack It On', kind: 'Passive', text: 'Getting hit grows you: more health and damage.' },
    skins: [
      { id: 'classic', name: 'Classic', body: '#f4f7fa', belly: '#1b2024', accent: '#e0702a' },
      { id: 'coal', name: 'Coal', body: '#e4eaee', belly: '#0e1114', accent: '#c4502a' },
      { id: 'slush', name: 'Slush', body: '#cddde6', belly: '#2f4252', accent: '#e6b02a' },
    ],
  },
  // Fur-trapper crew: long fur coats, huge collars. Names are placeholders.
  {
    id: 'flint',
    name: 'Flint',
    role: 'Heavy hitter',
    health: 110,
    speed: 0.95,
    size: 2,
    ability: { name: 'Iron Arm', kind: 'Active', text: 'Wind up a crushing throw that knocks foes back.' },
    skins: [
      { id: 'timber', name: 'Timber', body: '#5e4030', belly: '#d8c9b0', accent: '#3a2a1e' },
      { id: 'blackbear', name: 'Black bear', body: '#26211e', belly: '#7a2626', accent: '#1a1512' },
      { id: 'snowfox', name: 'Snow fox', body: '#e6e1d8', belly: '#2e2b28', accent: '#4a3a2c' },
    ],
  },
  {
    id: 'pelt',
    name: 'Pelt',
    role: 'Trapper',
    health: 100,
    speed: 1,
    size: 2,
    ability: { name: 'Snare', kind: 'Active', text: 'Drop a hidden snow trap that slows the first foe in.' },
    skins: [
      { id: 'redfox', name: 'Red fox', body: '#7e3620', belly: '#e3d3bb', accent: '#2f2219' },
      { id: 'greywolf', name: 'Grey wolf', body: '#474e56', belly: '#cfd3d6', accent: '#23272b' },
      { id: 'sable', name: 'Sable', body: '#3a281c', belly: '#c8b089', accent: '#1d140e' },
    ],
  },
  {
    id: 'ridge',
    name: 'Ridge',
    role: 'Scout',
    health: 95,
    speed: 1.05,
    size: 2,
    ability: { name: 'Whiteout', kind: 'Active', text: 'Throw a powder bomb that blinds nearby foes.' },
    skins: [
      { id: 'coyote', name: 'Coyote', body: '#94704c', belly: '#efe6d6', accent: '#3b2b1f' },
      { id: 'midnight', name: 'Midnight', body: '#1e2330', belly: '#a33b2e', accent: '#14171f' },
      { id: 'lynx', name: 'Lynx', body: '#75644f', belly: '#e0d6c4', accent: '#2c241b' },
    ],
  },
];

export function getCharacter(id: CharacterId): Character {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export function getSkin(character: Character, skinId: string): Skin {
  return character.skins.find((s) => s.id === skinId) ?? character.skins[0];
}
