import { describe, expect, it } from 'vitest';
import { ME, Streaks } from '../sim/streaks';
import { ANNOUNCER_CLIPS, announcerClip, announcerClipUrl } from './announcer';

/** The clip files in public/ (lazy imports that never run; only the paths are used). */
const files = Object.keys(import.meta.glob('../../public/audio/announcer/*.mp3', { query: '?url' }));

/** Everything the announcer can say: a long streak of ours, plus breaking someone else's spree. */
function allPhrases(): Set<string> {
  const streaks = new Streaks();
  const said = new Set<string>();
  const freeze = (by: string, victim: string, now: number) => {
    for (const s of streaks.freeze({ by, victim, byName: by, victimName: victim, now })) if (s.say) said.add(s.say);
  };
  for (let i = 0; i < 10; i++) freeze(ME, `v${i}`, i);
  for (let i = 0; i < 3; i++) freeze('rival', `w${i}`, 100 + i * 10);
  freeze(ME, 'rival', 200);
  return said;
}

describe('announcer clips', () => {
  it('has a clip on disk for every line the streaks say', () => {
    const phrases = allPhrases();
    expect(phrases.size).toBe(10);
    for (const phrase of phrases) {
      const clip = announcerClip(phrase);
      expect(clip, phrase).not.toBeNull();
      expect(files, phrase).toContain(`../../public/audio/announcer/${clip}.mp3`);
    }
  });

  it('ignores punctuation and case, and has nothing for unknown lines', () => {
    expect(announcerClip('DOUBLE FREEZE')).toBe('double-freeze');
    expect(announcerClip('Brrr-zerk!')).toBe('brr-zerk');
    expect(announcerClip('Hello')).toBeNull();
    expect(ANNOUNCER_CLIPS).toHaveLength(15);
  });

  it('[match] has a clip on disk for every match line', () => {
    for (const phrase of ['Match over!', 'Winner!', 'One minute remaining!', 'Fight!', 'New round!']) {
      const clip = announcerClip(phrase);
      expect(clip, phrase).not.toBeNull();
      expect(files, phrase).toContain(`../../public/audio/announcer/${clip}.mp3`);
    }
  });

  it('resolves clips relative to the page, under a subpath too', () => {
    expect(announcerClipUrl('on-ice', 'https://x.github.io/brr-zerker/')).toBe('https://x.github.io/brr-zerker/audio/announcer/on-ice.mp3');
    expect(announcerClipUrl('on-ice', 'https://x.github.io/brr-zerker/index.html')).toBe(
      'https://x.github.io/brr-zerker/audio/announcer/on-ice.mp3',
    );
  });
});
