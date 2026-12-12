// Synthesized sound effects: oscillators, filtered noise and envelopes, so there are no audio files to load
// (except the announcer's short voice clips, preloaded once audio is unlocked).
// Nothing plays until unlock() runs from a user gesture (Safari requires that), and every call is a quiet
// no-op when Web Audio is missing, suspended or muted.

import { ANNOUNCER_CLIPS, announcerClip, announcerClipUrl } from './announcer'; // [streaks]
import {
  distanceGain,
  landingGain,
  MUTED_KEY,
  readSetting,
  stereoPan,
  VOLUME_KEY,
  writeSetting,
} from './math';

/** Anything with a position; THREE.Vector3 fits. */
export interface Point {
  x: number;
  y: number;
  z: number;
}

const MAX_VOICES = 24;
/** Important feedback (hit confirm, getting hit, frozen) may go this far over the cap. */
const PRIORITY_HEADROOM = 8;
/** Quieter than this after distance falloff isn't worth a voice. */
const MIN_GAIN = 0.02;
const DEFAULT_VOLUME = 0.7;
/** Hits closer together than this (s) count as a streak, and each one sounds a little higher. */
const STREAK_WINDOW = 1.5;
/** [streaks] Announcer clip level, and how far the other sounds duck while it talks. */
const ANNOUNCER_GAIN = 0.9;
const DUCK = 0.6;
/** [streaks] Fade (s) when the announcer is cut off. */
const ANNOUNCER_FADE = 0.06;

type Ctx = AudioContext;

interface Voice {
  /** Where this sound's sources connect. */
  input: GainNode;
  nodes: AudioNode[];
  pending: number;
}

const storage = () => window.localStorage;

function contextClass(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

export class Sfx {
  /** Called when M toggles mute, e.g. to show a HUD message. */
  onMuteChange?: (muted: boolean) => void;

  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  /** Every sound but the announcer goes through this, so the announcer can duck them. */
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices = 0;
  private _muted = readSetting(storage, MUTED_KEY) === '1';
  private _volume = clampVolume(Number(readSetting(storage, VOLUME_KEY) ?? DEFAULT_VOLUME));
  private readonly listener = { x: 0, y: 0, z: 0, yaw: 0 };
  private lastPad = -Infinity;
  private lastHit = -Infinity;
  private streak = 0;
  /** [streaks] The announcer's decoded clips, by name, and the one playing. */
  private readonly clips = new Map<string, AudioBuffer>();
  private speaking: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  constructor() {
    if (typeof document === 'undefined') return;
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      this.muted = !this.muted;
      this.onMuteChange?.(this.muted);
    });
  }

  get muted() {
    return this._muted;
  }

  set muted(value: boolean) {
    this._muted = value;
    writeSetting(storage, MUTED_KEY, value ? '1' : '0');
    this.applyVolume();
    if (value) this.cancelAnnounce(); // [streaks]
  }

  /** Master volume, 0..1. */
  get volume() {
    return this._volume;
  }

  set volume(value: number) {
    this._volume = clampVolume(value);
    writeSetting(storage, VOLUME_KEY, String(this._volume));
    this.applyVolume();
  }

  /** Create or resume the AudioContext. Call from a click/tap/key handler; safe to call repeatedly. */
  unlock() {
    try {
      if (!this.ctx) {
        const Context = contextClass();
        if (!Context) return;
        const ctx = new Context();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.connect(ctx.destination);
        this.bus = ctx.createGain();
        this.bus.connect(this.master);
        this.applyVolume();
        this.noise = makeNoise(ctx);
        // Contexts get suspended again (Safari after a tab switch or a call); any later gesture resumes them
        const resume = () => this.resume();
        for (const type of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(type, resume, true);
        // Older iOS only unlocks output once something plays inside the gesture
        const silence = ctx.createBufferSource();
        silence.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        silence.connect(ctx.destination);
        silence.start();
        this.loadClips(ctx); // [streaks]
      }
      this.resume();
    } catch {
      // No audio on this browser; the game plays silently
      this.ctx = null;
    }
  }

  /** Where the camera is and which way it faces (yaw 0 faces -Z), for positional sounds. Call once a frame. */
  setListener(position: Point, yaw: number) {
    this.listener.x = position.x;
    this.listener.y = position.y;
    this.listener.z = position.z;
    this.listener.yaw = yaw;
  }

  // ---- Sounds. `at` makes a sound positional; without it, it plays centered at full volume. ----

  /** Whoosh of a thrown snowball. */
  throw(at?: Point) {
    const v = this.voice(at, 0.5);
    if (!v) return;
    const t = this.now();
    this.noiseBurst(v, 'bandpass', 700, 2200, 1.2, t, 0.2, 0.55, 0.01);
    this.tone(v, 'sine', 260, 140, t, 0.09, 0.12);
  }

  /** Soft crunchy thud of a snowball hitting something. */
  splat(at?: Point) {
    const v = this.voice(at, 0.7);
    if (!v) return;
    const t = this.now();
    const pitch = 0.85 + Math.random() * 0.3;
    this.noiseBurst(v, 'lowpass', 2600 * pitch, 350, 0.8, t, 0.16, 0.7);
    this.noiseBurst(v, 'bandpass', 3800 * pitch, 2000, 2, t, 0.05, 0.25);
    this.tone(v, 'sine', 170 * pitch, 55, t, 0.13, 0.55);
  }

  /** Launcher or bomb blast: a deep boom under a snowy crack. */
  explosion(at?: Point) {
    const v = this.voice(at, 1, true);
    if (!v) return;
    const t = this.now();
    this.noiseBurst(v, 'lowpass', 2200, 110, 0.7, t, 0.7, 1, 0.004);
    this.tone(v, 'sine', 130, 32, t, 0.75, 1, 0.004);
    this.noiseBurst(v, 'highpass', 3000, 1200, 0.8, t, 0.12, 0.45);
  }

  /** Our snowball hit someone: the most important feedback, so it's bright, short and never dropped. */
  hitConfirm() {
    const v = this.voice(undefined, 0.5, true);
    if (!v) return;
    const t = this.now();
    // Rises a little with each hit in a quick streak
    this.streak = t - this.lastHit < STREAK_WINDOW ? this.streak + 1 : 0;
    this.lastHit = t;
    const lift = 1 + Math.min(this.streak, 6) * 0.05;
    this.tone(v, 'triangle', 1900 * lift, 2400 * lift, t, 0.07, 0.6);
    this.tone(v, 'sine', 2850 * lift, 2850 * lift, t + 0.035, 0.09, 0.35);
    this.noiseBurst(v, 'highpass', 6000, 6000, 0.7, t, 0.02, 0.15);
  }

  /** We got hit: low thump. */
  hurt() {
    const v = this.voice(undefined, 0.7, true);
    if (!v) return;
    const t = this.now();
    this.tone(v, 'sine', 130, 42, t, 0.28, 0.9);
    this.noiseBurst(v, 'lowpass', 700, 150, 0.7, t, 0.18, 0.6);
  }

  /** Icy shimmer: rising arpeggio over a hiss. Quieter and positional when it's someone else. */
  frozen(at?: Point) {
    const v = this.voice(at, at ? 0.35 : 0.5, true);
    if (!v) return;
    const t = this.now();
    const notes = [1318.5, 1568, 1975.5, 2637, 3136];
    notes.forEach((f, i) => this.tone(v, 'triangle', f, f, t + i * 0.055, 0.45, 0.35));
    notes.forEach((f, i) => this.tone(v, 'sine', f * 2.01, f * 2.01, t + 0.02 + i * 0.055, 0.3, 0.12));
    this.noiseBurst(v, 'highpass', 7000, 9000, 0.5, t, 0.7, 0.18, 0.05);
  }

  /** Someone else got frozen, wherever they are. Silent if we don't know where. */
  otherFrozen(at: Point | undefined) {
    if (at) this.frozen(at);
  }

  /** Back in the game after a freeze. */
  respawn() {
    const v = this.voice(undefined, 0.4, true);
    if (!v) return;
    const t = this.now();
    this.tone(v, 'sine', 784, 784, t, 0.3, 0.5);
    this.tone(v, 'sine', 1175, 1175, t + 0.09, 0.4, 0.5);
    this.tone(v, 'triangle', 1568, 1568, t + 0.09, 0.25, 0.15);
  }

  /** Grabbed something off a pedestal: quick bright two-note blip. Power-ups get a bigger chord. Positional for peers. */
  pickup(powerup = false, at?: Point) {
    const v = this.voice(at, at ? 0.3 : 0.45, true);
    if (!v) return;
    const t = this.now();
    this.tone(v, 'triangle', 880, 1320, t, 0.08, 0.5);
    this.tone(v, 'sine', 1760, 1760, t + 0.06, 0.12, 0.35);
    this.noiseBurst(v, 'highpass', 5000, 7000, 0.6, t, 0.05, 0.12);
    if (powerup) [523, 659, 784, 1047].forEach((f, i) => this.tone(v, 'sawtooth', f, f, t + 0.1 + i * 0.05, 0.35, 0.12));
  }

  /** A power-up just reappeared on the map: low swell under a shimmer, so players hear where to fight. */
  powerupSpawn(at?: Point) {
    const v = this.voice(at, 0.45, true);
    if (!v) return;
    const t = this.now();
    this.tone(v, 'sine', 110, 220, t, 0.7, 0.5);
    [1568, 2093, 2637].forEach((f, i) => this.tone(v, 'triangle', f, f, t + 0.2 + i * 0.08, 0.4, 0.15));
  }

  jump() {
    const v = this.voice(undefined, 0.18);
    if (!v) return;
    const t = this.now();
    this.tone(v, 'sine', 260, 480, t, 0.09, 0.6);
    this.noiseBurst(v, 'bandpass', 1800, 2600, 1.5, t, 0.05, 0.35);
  }

  /** Swish of a dodge. */
  dodge() {
    const v = this.voice(undefined, 0.35);
    if (!v) return;
    const t = this.now();
    this.noiseBurst(v, 'bandpass', 3200, 700, 1.6, t, 0.2, 0.8, 0.02);
  }

  /** Landing crunch, louder the harder the landing. Soft landings are silent. */
  land(impactSpeed: number) {
    const gain = landingGain(impactSpeed);
    if (gain <= 0) return;
    const v = this.voice(undefined, 0.15 + 0.55 * gain);
    if (!v) return;
    const t = this.now();
    this.noiseBurst(v, 'lowpass', 1400 + 1400 * gain, 250, 0.8, t, 0.12 + 0.1 * gain, 0.8);
    this.tone(v, 'sine', 110, 45, t, 0.12 + 0.08 * gain, 0.6 * gain);
  }

  /** Jump pad boing. Debounced, since the pad can catch the player for a couple of ticks. */
  jumpPad() {
    if (!this.ctx) return;
    const t = this.now();
    if (t - this.lastPad < 0.3) return;
    this.lastPad = t;
    const v = this.voice(undefined, 0.4);
    if (!v) return;
    this.tone(v, 'square', 110, 440, t, 0.32, 0.18, 0.005, 2400);
    this.tone(v, 'sine', 140, 560, t, 0.35, 0.6);
  }

  /** Snow crunch underfoot, or a squeak on ice. */
  footstep(at?: Point, onIce = false) {
    const v = this.voice(at, at ? 0.22 : 0.14);
    if (!v) return;
    const t = this.now();
    const pitch = 0.8 + Math.random() * 0.4;
    if (onIce) {
      this.tone(v, 'sine', 1500 * pitch, 2300 * pitch, t, 0.06, 0.35);
      this.noiseBurst(v, 'highpass', 5000, 5000, 0.7, t, 0.04, 0.3);
      return;
    }
    this.noiseBurst(v, 'bandpass', 1700 * pitch, 900, 1.1, t, 0.06, 0.9);
    this.noiseBurst(v, 'bandpass', 2600 * pitch, 1500, 1.4, t + 0.04, 0.05, 0.6);
  }

  /** The local player's movement events from the last tick. */
  movement(events: { jumped: boolean; dodged: boolean; padLaunched: boolean; landed: boolean; landingSpeed: number }) {
    if (events.padLaunched) this.jumpPad();
    else if (events.jumped) this.jump();
    if (events.dodged) this.dodge();
    if (events.landed) this.land(events.landingSpeed);
  }

  /** A player joined the room. */
  joined() {
    const v = this.voice(undefined, 0.3);
    if (!v) return;
    const t = this.now();
    this.tone(v, 'sine', 1047, 1047, t, 0.14, 0.6);
    this.tone(v, 'sine', 1568, 1568, t + 0.1, 0.22, 0.6);
  }

  // ---- [match] Match flow ----

  /** Countdown beep: a short square blip; the last one ("Fight!") is higher and longer. */
  matchBeep(final = false) {
    const v = this.voice(undefined, 0.35, true);
    if (!v) return;
    const t = this.now();
    const f = final ? 1318.5 : 659.25;
    this.tone(v, 'square', f, f, t, final ? 0.45 : 0.14, 0.18, 0.004, 3200);
    this.tone(v, 'sine', f * 2, f * 2, t, final ? 0.4 : 0.12, 0.12);
  }

  /** Victory fanfare: a rising brass-ish arpeggio into a held major chord over an ice-crack shimmer. */
  fanfare() {
    const v = this.voice(undefined, 0.5, true);
    if (!v) return;
    const t = this.now() + 0.05;
    const C = 523.25;
    const notes = [0, 4, 7, 12];
    notes.forEach((step, i) => {
      const f = C * Math.pow(2, step / 12);
      this.tone(v, 'sawtooth', f, f, t + i * 0.13, 0.16, 0.12, 0.01, 2400);
      this.tone(v, 'triangle', f, f, t + i * 0.13, 0.18, 0.2);
    });
    const hold = t + notes.length * 0.13;
    for (const step of [0, 4, 7, 12, 16]) {
      const f = C * Math.pow(2, step / 12);
      this.tone(v, 'sawtooth', f, f * 1.002, hold, 1.4, 0.07, 0.03, 2000);
      this.tone(v, 'triangle', f, f, hold, 1.5, 0.12, 0.02);
    }
    this.tone(v, 'sine', 130.8, 65.4, hold, 0.9, 0.5); // boom
    this.noiseBurst(v, 'highpass', 6000, 11000, 0.6, hold, 1.2, 0.14, 0.02);
    for (let i = 0; i < 6; i++) {
      const f = C * 4 * Math.pow(2, [0, 4, 7, 12, 7, 16][i] / 12);
      this.tone(v, 'sine', f, f, hold + 0.1 + i * 0.07, 0.3, 0.08);
    }
  }

  // ---- [streaks] Freeze-streak splashes ----

  /**
   * Stinger for a streak splash: a whoosh into an ice crack, then a shimmering arpeggio. Level 0 (a plain
   * freeze) is short and bright; each level up is higher, longer and more layered, up to 5 (Brr-zerk).
   */
  stinger(level: number) {
    const L = Math.max(0, Math.min(5, Math.round(level)));
    const v = this.voice(undefined, 0.42 + L * 0.03, true);
    if (!v) return;
    const t = this.now();
    const hit = t + 0.09; // the crack lands with the splash's slam
    // Whoosh rising into the impact
    this.noiseBurst(v, 'bandpass', 500, 2600 + L * 700, 1.4, t, 0.1 + 0.02 * L, 0.35 + 0.05 * L, 0.06);
    // Crack: a sharp bright snap over a low thump
    this.noiseBurst(v, 'highpass', 3200, 1800, 0.9, hit, 0.07 + 0.01 * L, 0.9);
    this.noiseBurst(v, 'bandpass', 5200, 2400, 3, hit + 0.012, 0.05, 0.5);
    this.tone(v, 'sine', 170, 45, hit, 0.22 + 0.05 * L, 0.75);
    // Shimmer: an icy arpeggio, two semitones higher per level, with more notes
    const root = 1046.5 * Math.pow(2, (2 * L) / 12);
    const steps = [0, 4, 7, 12, 16, 19, 24, 28];
    const count = 3 + L;
    for (let i = 0; i < count; i++) {
      const f = root * Math.pow(2, steps[i % steps.length] / 12);
      const at = hit + 0.03 + i * (0.05 - L * 0.004);
      this.tone(v, 'triangle', f, f, at, 0.28 + 0.06 * L, 0.26);
      this.tone(v, 'sine', f * 2.01, f * 2.01, at + 0.01, 0.2 + 0.05 * L, 0.08);
    }
    this.noiseBurst(v, 'highpass', 7000, 10000, 0.5, hit, 0.4 + 0.15 * L, 0.16 + 0.02 * L, 0.04);
    if (L >= 2) {
      // Frosty pad under it: detuned, filtered saws on root, fifth and octave
      const pad = root / 4;
      for (const [f, d] of [[pad, 1], [pad * 1.5, 1.004], [pad * 2, 0.996]] as const) {
        this.tone(v, 'sawtooth', f * d, f * d, hit, 0.45 + 0.18 * L, 0.06 + 0.01 * L, 0.05, 1400 + 300 * L);
      }
    }
    if (L >= 3) this.tone(v, 'sine', 90, 32, hit, 0.5 + 0.1 * L, 0.7); // boom
    if (L >= 4) {
      // The ice fractures again
      this.noiseBurst(v, 'highpass', 2600, 1500, 0.9, hit + 0.22, 0.08, 0.7);
      this.tone(v, 'triangle', root * 2, root * 2.5, hit + 0.24, 0.5, 0.12);
    }
    if (L >= 5) this.tone(v, 'square', 220, 110, hit + 0.05, 0.9, 0.08, 0.02, 900); // the "zerk" growl
  }

  /** The announcer says a phrase, replacing whatever it was saying. Silent when muted, locked or the clip is missing. */
  announce(phrase: string, delaySeconds = 0.12) {
    this.cancelAnnounce();
    const ctx = this.ctx;
    const name = announcerClip(phrase);
    const buffer = name ? this.clips.get(name) : undefined;
    if (!ctx || !this.master || !buffer || this._muted || this._volume <= 0 || ctx.state !== 'running') return;
    try {
      const start = ctx.currentTime + delaySeconds;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = ANNOUNCER_GAIN;
      source.connect(gain).connect(this.master);
      const speaking = { source, gain };
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (this.speaking !== speaking) return;
        this.speaking = null;
        this.duck(false);
      };
      source.start(start);
      this.speaking = speaking;
      this.duck(true, start);
    } catch {
      // The stinger still played
    }
  }

  /** Stop the announcer with a quick fade (a newer splash took over, or mute). */
  cancelAnnounce() {
    const ctx = this.ctx;
    const speaking = this.speaking;
    if (!ctx || !speaking) return;
    this.speaking = null;
    try {
      const t = ctx.currentTime;
      speaking.gain.gain.cancelScheduledValues(t);
      speaking.gain.gain.setTargetAtTime(0, t, ANNOUNCER_FADE / 3);
      speaking.source.stop(t + ANNOUNCER_FADE * 2);
    } catch {
      // Already stopped
    }
    this.duck(false);
  }

  /** Lower the other sounds while the announcer talks, and bring them back after. */
  private duck(on: boolean, at = this.now()) {
    const gain = this.bus?.gain;
    if (!gain) return;
    gain.cancelScheduledValues(at);
    gain.setTargetAtTime(on ? DUCK : 1, at, on ? 0.04 : 0.15);
  }

  /** Fetch and decode every announcer clip, once. Missing or undecodable clips are skipped quietly. */
  private loadClips(ctx: Ctx) {
    if (typeof document === 'undefined' || typeof fetch !== 'function') return;
    for (const name of ANNOUNCER_CLIPS) {
      Promise.resolve()
        .then(() => fetch(announcerClipUrl(name, document.baseURI)))
        .then((response) => (response.ok ? response.arrayBuffer() : null))
        .then((data) => (data ? decode(ctx, data) : null))
        .then((buffer) => {
          if (buffer) this.clips.set(name, buffer);
        })
        .catch(() => {});
    }
  }

  // ---- Plumbing ----

  private now() {
    return this.ctx?.currentTime ?? 0;
  }

  private resume() {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'running') return;
    ctx.resume().catch(() => {});
  }

  private applyVolume() {
    if (!this.master || !this.ctx) return;
    this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, this.ctx.currentTime, 0.02);
  }

  /**
   * A new sound's output: a gain (and a stereo panner if positional) into the master bus. Null if the sound
   * shouldn't play: no context yet, suspended, muted, too far away, or too many sounds already playing.
   */
  private voice(at: Point | undefined, gain: number, priority = false): Voice | null {
    const ctx = this.ctx;
    const master = this.bus;
    if (!ctx || !master || !this.noise || this._muted || ctx.state !== 'running') return null;
    if (this.voices >= MAX_VOICES + (priority ? PRIORITY_HEADROOM : 0)) return null;
    let pan = 0;
    if (at) {
      const { x, y, z, yaw } = this.listener;
      const dx = at.x - x;
      const dz = at.z - z;
      gain *= distanceGain(Math.hypot(dx, at.y - y, dz));
      if (gain < MIN_GAIN) return null;
      pan = stereoPan(dx, dz, yaw);
    }
    const input = ctx.createGain();
    input.gain.value = gain;
    const nodes: AudioNode[] = [input];
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      input.connect(panner).connect(master);
      nodes.push(panner);
    } else {
      input.connect(master);
    }
    this.voices++;
    return { input, nodes, pending: 0 };
  }

  /** Register a source on a voice; when the voice's last source ends, all its nodes are disconnected. */
  private track(v: Voice, source: AudioScheduledSourceNode, ...nodes: AudioNode[]) {
    v.pending++;
    v.nodes.push(source, ...nodes);
    source.onended = () => {
      if (--v.pending > 0) return;
      for (const node of v.nodes) node.disconnect();
      v.nodes.length = 0;
      this.voices--;
    };
  }

  /** An oscillator sweeping from f0 to f1 Hz with a fast attack and exponential decay. */
  private tone(
    v: Voice,
    type: OscillatorType,
    f0: number,
    f1: number,
    start: number,
    duration: number,
    peak: number,
    attack = 0.005,
    lowpass?: number,
  ) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, start + duration);
    const env = envelope(ctx, start, duration, peak, attack);
    const nodes: AudioNode[] = [env];
    if (lowpass) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lowpass;
      osc.connect(filter).connect(env);
      nodes.push(filter);
    } else {
      osc.connect(env);
    }
    env.connect(v.input);
    osc.start(start);
    osc.stop(start + duration + 0.02);
    this.track(v, osc, ...nodes);
  }

  /** Filtered white noise whose filter sweeps from f0 to f1 Hz. */
  private noiseBurst(
    v: Voice,
    type: BiquadFilterType,
    f0: number,
    f1: number,
    q: number,
    start: number,
    duration: number,
    peak: number,
    attack = 0.003,
  ) {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, start);
    if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(f1, start + duration);
    const env = envelope(ctx, start, duration, peak, attack);
    source.connect(filter).connect(env).connect(v.input);
    // A random offset into the shared buffer, so repeated bursts don't sound identical
    const offset = Math.random() * Math.max(0, this.noise!.duration - duration - 0.05);
    source.start(start, offset, duration + 0.02);
    this.track(v, source, filter, env);
  }
}

function envelope(ctx: Ctx, start: number, duration: number, peak: number, attack: number): GainNode {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  return env;
}

function makeNoise(ctx: Ctx): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** decodeAudioData that works with both the callback-only (older Safari) and promise forms. */
function decode(ctx: Ctx, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const result = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined;
    result?.catch?.(() => {}); // the callback already rejected; don't leave an unhandled rejection
  });
}

function clampVolume(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : DEFAULT_VOLUME;
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/** The game's one sound effects player. */
export const sfx = new Sfx();
