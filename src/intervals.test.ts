import { describe, expect, it } from 'vitest';
import {
  ALL_INTERVAL_IDS,
  describeDelta,
  INTERVALS,
  intervalById,
  normalizeIntervalIds,
  signedSemitones,
} from './intervals.js';

describe('interval table', () => {
  it('covers the four intervals the trainer drills', () => {
    expect(INTERVALS.map((i) => [i.id, i.semitones])).toEqual([
      ['half-step', 1],
      ['whole-step', 2],
      ['minor-third', 3],
      ['major-third', 4],
    ]);
    expect(ALL_INTERVAL_IDS).toHaveLength(4);
  });

  it('looks intervals up by id', () => {
    expect(intervalById('major-third')?.semitones).toBe(4);
    expect(intervalById('nope' as never)).toBeUndefined();
  });
});

describe('signedSemitones', () => {
  it('is positive going up and negative going down', () => {
    const minorThird = intervalById('minor-third')!;
    expect(signedSemitones(minorThird, 'up')).toBe(3);
    expect(signedSemitones(minorThird, 'down')).toBe(-3);
  });
});

describe('normalizeIntervalIds', () => {
  it('drops unknown ids', () => {
    expect(normalizeIntervalIds(['half-step', 'tritone', 'major-third'])).toEqual([
      'half-step',
      'major-third',
    ]);
  });

  it('restores canonical order regardless of input order', () => {
    expect(normalizeIntervalIds(['major-third', 'half-step'])).toEqual([
      'half-step',
      'major-third',
    ]);
  });

  it('returns nothing for an empty or entirely unknown list', () => {
    expect(normalizeIntervalIds([])).toEqual([]);
    expect(normalizeIntervalIds(['garbage'])).toEqual([]);
  });
});

describe('describeDelta', () => {
  it('names the intervals being drilled', () => {
    expect(describeDelta(3)).toBe('3 semitones up, a minor 3rd');
    expect(describeDelta(-1)).toBe('1 semitone down, a half step');
  });

  it('falls back to a plain count for other distances', () => {
    expect(describeDelta(7)).toBe('7 semitones up');
    expect(describeDelta(-5)).toBe('5 semitones down');
  });

  it('handles the degenerate cases', () => {
    expect(describeDelta(0)).toBe('the same key');
    expect(describeDelta(12)).toBe('an octave up');
    expect(describeDelta(-12)).toBe('an octave down');
  });
});
