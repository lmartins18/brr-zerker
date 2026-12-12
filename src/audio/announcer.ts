// [streaks] The announcer's lines: pre-generated neural TTS clips (a booming Santa-style arena announcer) in
// public/audio/announcer/, made by tools/announcer/generate.sh. This maps each phrase that src/sim/streaks.ts
// says to its clip.

/** Phrase (lowercase letters only) -> clip file name, without the .mp3. */
const CLIPS: Record<string, string> = {
  firstfrost: 'first-frost',
  doublefreeze: 'double-freeze',
  triplefreeze: 'triple-freeze',
  multifreeze: 'multi-freeze',
  brrrzerk: 'brr-zerk',
  onice: 'on-ice',
  snowtacular: 'snowtacular',
  unfreezable: 'unfreezable',
  avalanche: 'avalanche',
  icebreaker: 'icebreaker',
  // [match] Match flow
  matchover: 'match-over',
  winner: 'winner',
  oneminuteremaining: 'one-minute',
  fight: 'fight',
  newround: 'round',
};

/** Every clip, for preloading. */
export const ANNOUNCER_CLIPS: readonly string[] = Object.values(CLIPS);

/** The clip for a phrase ("Double freeze!" -> "double-freeze"), or null if there isn't one. */
export function announcerClip(phrase: string): string | null {
  return CLIPS[phrase.toLowerCase().replace(/[^a-z]/g, '')] ?? null;
}

/** Where a clip is served: relative to the page, so it works under the GitHub Pages subpath too. */
export function announcerClipUrl(name: string, base: string): string {
  return new URL(`audio/announcer/${name}.mp3`, base).href;
}
