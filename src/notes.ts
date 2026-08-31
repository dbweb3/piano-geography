/**
 * Note model. Everything is keyed on MIDI note numbers: middle C is 60 ("C4"),
 * and A440 is 69. Pitch class is the note within an octave, 0 = C .. 11 = B.
 */

export type AccidentalStyle = 'sharps' | 'flats' | 'both';
export type Accidental = 'sharp' | 'flat';

export const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;
export const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'] as const;

/** Pitch classes that are black keys on a piano. */
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export const MIDDLE_C = 60;

export function pitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

/** Scientific pitch notation octave: MIDI 60 is octave 4. */
export function octaveOf(midi: number): number {
  return Math.floor(midi / 12) - 1;
}

export function isBlackKey(midi: number): boolean {
  return BLACK_PITCH_CLASSES.has(pitchClass(midi));
}

export function isWhiteKey(midi: number): boolean {
  return !isBlackKey(midi);
}

/** Equal-tempered frequency in Hz, tuned to A4 = 440. */
export function frequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Name for a pitch class. White keys have one name; black keys are spelled
 * either as a sharp or a flat.
 */
export function pitchClassName(pc: number, accidental: Accidental = 'sharp'): string {
  const table = accidental === 'flat' ? FLAT_NAMES : SHARP_NAMES;
  return table[((pc % 12) + 12) % 12]!;
}

export function noteName(
  midi: number,
  options: { accidental?: Accidental; withOctave?: boolean } = {},
): string {
  const { accidental = 'sharp', withOctave = false } = options;
  const name = pitchClassName(pitchClass(midi), accidental);
  if (!withOctave) return name;
  // A flat-spelled black key belongs to the octave of the letter above it,
  // which is the same octave for every accidental in this 12-tone layout.
  return `${name}${octaveOf(midi)}`;
}

/**
 * Both spellings of a black key, e.g. "C♯ / D♭". White keys return the single
 * name unchanged.
 */
export function bothNames(pc: number): string {
  const sharp = pitchClassName(pc, 'sharp');
  const flat = pitchClassName(pc, 'flat');
  return sharp === flat ? sharp : `${sharp} / ${flat}`;
}

/**
 * Every name a key answers to, e.g. "C♯4 / D♭4" for a black key and "E4" for a
 * white one. Used when confirming an answer, so the equivalence is stated
 * rather than implied.
 */
export function fullNoteName(midi: number, withOctave = true): string {
  const sharp = noteName(midi, { accidental: 'sharp', withOctave });
  const flat = noteName(midi, { accidental: 'flat', withOctave });
  return sharp === flat ? sharp : `${sharp} / ${flat}`;
}

/** Resolve an `AccidentalStyle` setting into the spelling for one question. */
export function resolveAccidental(style: AccidentalStyle, random: () => number = Math.random): Accidental {
  if (style === 'sharps') return 'sharp';
  if (style === 'flats') return 'flat';
  return random() < 0.5 ? 'sharp' : 'flat';
}

/** Inclusive list of MIDI numbers in a range, optionally white keys only. */
export function notesInRange(low: number, high: number, includeBlackKeys = true): number[] {
  const notes: number[] = [];
  for (let midi = low; midi <= high; midi++) {
    if (includeBlackKeys || isWhiteKey(midi)) notes.push(midi);
  }
  return notes;
}

/**
 * Parse a note name such as "C", "F#4", "Bb3", "D♯5" into a pitch class and
 * optional octave. Returns null if the name is not a valid note.
 */
export function parseNoteName(input: string): { pitchClass: number; octave: number | null } | null {
  const match = /^\s*([A-Ga-g])\s*([#♯b♭]?)\s*(-?\d+)?\s*$/.exec(input);
  if (!match) return null;
  const [, letter, accidental, octaveText] = match;

  const letterToPc: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let pc = letterToPc[letter!.toUpperCase()]!;
  if (accidental === '#' || accidental === '♯') pc += 1;
  else if (accidental === 'b' || accidental === '♭') pc -= 1;

  return {
    pitchClass: ((pc % 12) + 12) % 12,
    octave: octaveText === undefined ? null : Number(octaveText),
  };
}
