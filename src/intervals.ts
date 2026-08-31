/**
 * Interval model for the interval trainer. Intervals are held as a count of
 * semitones, which is all the keyboard cares about — a minor third is three
 * keys, black or white, regardless of how the two notes are spelled.
 */

export type IntervalId = 'half-step' | 'whole-step' | 'minor-third' | 'major-third';

/** Whether the target sits above or below the highlighted key. */
export type Direction = 'up' | 'down';

export interface IntervalDef {
  id: IntervalId;
  /** Reads inside a sentence: "a minor 3rd above the highlighted key". */
  label: string;
  /** Standalone, for the prompt and the settings checkboxes. */
  short: string;
  semitones: number;
}

export const INTERVALS: readonly IntervalDef[] = [
  { id: 'half-step', label: 'half step', short: 'Half step', semitones: 1 },
  { id: 'whole-step', label: 'whole step', short: 'Whole step', semitones: 2 },
  { id: 'minor-third', label: 'minor 3rd', short: 'Minor 3rd', semitones: 3 },
  { id: 'major-third', label: 'major 3rd', short: 'Major 3rd', semitones: 4 },
];

export const ALL_INTERVAL_IDS: IntervalId[] = INTERVALS.map((i) => i.id);

const BY_ID = new Map(INTERVALS.map((i) => [i.id, i]));

export function intervalById(id: IntervalId): IntervalDef | undefined {
  return BY_ID.get(id);
}

/** Semitones to add to the root: positive going up, negative going down. */
export function signedSemitones(interval: IntervalDef, direction: Direction): number {
  return direction === 'up' ? interval.semitones : -interval.semitones;
}

/** Drop unknown ids and preserve the canonical order, so a stored list is safe. */
export function normalizeIntervalIds(ids: readonly string[]): IntervalId[] {
  return ALL_INTERVAL_IDS.filter((id) => ids.includes(id));
}

/**
 * Plain-language size of a jump, for telling a student how far off they were.
 * Names the interval too when it is one they are being drilled on.
 */
export function describeDelta(semitones: number): string {
  const size = Math.abs(semitones);
  if (size === 0) return 'the same key';

  const direction = semitones > 0 ? 'up' : 'down';
  if (size === 12) return `an octave ${direction}`;

  const count = `${size} semitone${size === 1 ? '' : 's'} ${direction}`;
  const known = INTERVALS.find((i) => i.semitones === size);
  return known ? `${count}, a ${known.label}` : count;
}
