/**
 * Web Audio synthesis. Notes are built additively from a handful of decaying
 * partials, which is enough to read as "piano-ish" without shipping samples.
 */

import { frequency } from './notes.js';

/** Relative amplitude of each harmonic, and how fast it dies away. */
const PARTIALS = [
  { harmonic: 1, gain: 1.0, decay: 1.0 },
  { harmonic: 2, gain: 0.42, decay: 0.72 },
  { harmonic: 3, gain: 0.22, decay: 0.55 },
  { harmonic: 4, gain: 0.12, decay: 0.42 },
  { harmonic: 5, gain: 0.07, decay: 0.33 },
  { harmonic: 6, gain: 0.04, decay: 0.26 },
];

const SILENCE = 0.0001;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  /** When false, every play call is a no-op. */
  enabled = true;

  /**
   * Create or resume the context. Browsers only allow this from a user
   * gesture, so call it from the first click/keypress.
   */
  async resume(): Promise<void> {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  private ready(): { ctx: AudioContext; master: GainNode } | null {
    if (!this.enabled || !this.ctx || !this.master) return null;
    return { ctx: this.ctx, master: this.master };
  }

  /** Sound a single note. `delay` offsets the start, in seconds. */
  playNote(midi: number, { duration = 1.7, delay = 0, velocity = 1 }: PlayOptions = {}): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, master } = audio;

    const start = ctx.currentTime + delay;
    const f0 = frequency(midi);

    // High notes carry more perceived energy per unit gain, so taper them.
    const level = velocity * 0.28 * Math.pow(2, -(midi - 60) / 48);

    const voice = ctx.createGain();
    voice.gain.value = level;

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = Math.min(9000, f0 * 14);
    tone.Q.value = 0.4;

    voice.connect(tone).connect(master);

    for (const partial of PARTIALS) {
      const freq = f0 * partial.harmonic;
      if (freq > ctx.sampleRate / 2) break;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      // A touch of inharmonicity, as on a real string.
      osc.detune.value = (partial.harmonic - 1) * 1.5;

      const env = ctx.createGain();
      const peak = partial.gain;
      const tail = Math.max(0.12, duration * partial.decay);

      env.gain.setValueAtTime(SILENCE, start);
      env.gain.exponentialRampToValueAtTime(peak, start + 0.006);
      env.gain.exponentialRampToValueAtTime(SILENCE, start + tail);

      osc.connect(env).connect(voice);
      osc.start(start);
      osc.stop(start + tail + 0.05);
    }
  }

  /** Play several notes at once, e.g. to preview a range. */
  playChord(midis: number[], options: PlayOptions = {}): void {
    for (const midi of midis) this.playNote(midi, options);
  }

  /** A short dissonant buzz for a wrong answer. */
  playWrongCue(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, master } = audio;

    const start = ctx.currentTime;
    const duration = 0.26;

    const env = ctx.createGain();
    env.gain.setValueAtTime(SILENCE, start);
    env.gain.exponentialRampToValueAtTime(0.14, start + 0.01);
    env.gain.exponentialRampToValueAtTime(SILENCE, start + duration);

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 900;

    env.connect(tone).connect(master);

    // Two tones a semitone apart beat against each other: unmistakably "no".
    for (const freq of [155.6, 164.8]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(env);
      osc.start(start);
      osc.stop(start + duration + 0.05);
    }
  }

  close(): void {
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
  }
}

export interface PlayOptions {
  duration?: number;
  delay?: number;
  velocity?: number;
}
