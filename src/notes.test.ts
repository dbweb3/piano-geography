import { describe, expect, it } from 'vitest';
import {
  bothNames,
  frequency,
  isBlackKey,
  isWhiteKey,
  MIDDLE_C,
  noteName,
  notesInRange,
  octaveOf,
  parseNoteName,
  pitchClass,
  pitchClassName,
  resolveAccidental,
} from './notes.js';

describe('pitch arithmetic', () => {
  it('places middle C at MIDI 60, octave 4', () => {
    expect(MIDDLE_C).toBe(60);
    expect(octaveOf(60)).toBe(4);
    expect(pitchClass(60)).toBe(0);
  });

  it('handles octave boundaries', () => {
    expect(octaveOf(59)).toBe(3); // B3
    expect(octaveOf(72)).toBe(5); // C5
    expect(octaveOf(21)).toBe(0); // A0, lowest key on an 88
    expect(pitchClass(71)).toBe(11);
  });

  it('identifies the five black keys per octave', () => {
    const blacks = notesInRange(60, 71).filter(isBlackKey);
    expect(blacks.map(pitchClass)).toEqual([1, 3, 6, 8, 10]);
    expect(notesInRange(60, 71).filter(isWhiteKey)).toHaveLength(7);
  });

  it('tunes A4 to 440 Hz', () => {
    expect(frequency(69)).toBeCloseTo(440, 6);
    expect(frequency(81)).toBeCloseTo(880, 6);
    expect(frequency(57)).toBeCloseTo(220, 6);
    expect(frequency(60)).toBeCloseTo(261.6256, 3);
  });
});

describe('naming', () => {
  it('spells black keys as sharps or flats', () => {
    expect(pitchClassName(1, 'sharp')).toBe('C♯');
    expect(pitchClassName(1, 'flat')).toBe('D♭');
    expect(pitchClassName(10, 'flat')).toBe('B♭');
  });

  it('leaves white keys with a single name', () => {
    expect(pitchClassName(4, 'sharp')).toBe('E');
    expect(pitchClassName(4, 'flat')).toBe('E');
    expect(bothNames(4)).toBe('E');
  });

  it('shows both spellings for black keys', () => {
    expect(bothNames(6)).toBe('F♯ / G♭');
  });

  it('appends the octave when asked', () => {
    expect(noteName(60, { withOctave: true })).toBe('C4');
    expect(noteName(61, { accidental: 'flat', withOctave: true })).toBe('D♭4');
    expect(noteName(61)).toBe('C♯');
  });
});

describe('resolveAccidental', () => {
  it('respects a fixed style without consulting randomness', () => {
    const never = () => {
      throw new Error('should not be called');
    };
    expect(resolveAccidental('sharps', never)).toBe('sharp');
    expect(resolveAccidental('flats', never)).toBe('flat');
  });

  it('splits both ways when the style is mixed', () => {
    expect(resolveAccidental('both', () => 0.1)).toBe('sharp');
    expect(resolveAccidental('both', () => 0.9)).toBe('flat');
  });
});

describe('notesInRange', () => {
  it('is inclusive of both ends', () => {
    expect(notesInRange(60, 62)).toEqual([60, 61, 62]);
  });

  it('can exclude black keys', () => {
    expect(notesInRange(60, 64, false)).toEqual([60, 62, 64]);
  });

  it('returns nothing for an inverted range', () => {
    expect(notesInRange(64, 60)).toEqual([]);
  });
});

describe('parseNoteName', () => {
  it('parses naturals, sharps and flats', () => {
    expect(parseNoteName('C')).toEqual({ pitchClass: 0, octave: null });
    expect(parseNoteName('F#4')).toEqual({ pitchClass: 6, octave: 4 });
    expect(parseNoteName('Bb3')).toEqual({ pitchClass: 10, octave: 3 });
    expect(parseNoteName('d♯5')).toEqual({ pitchClass: 3, octave: 5 });
  });

  it('wraps Cb and B# around the octave', () => {
    expect(parseNoteName('Cb')?.pitchClass).toBe(11);
    expect(parseNoteName('B#')?.pitchClass).toBe(0);
  });

  it('rejects nonsense', () => {
    expect(parseNoteName('H')).toBeNull();
    expect(parseNoteName('')).toBeNull();
    expect(parseNoteName('C##')).toBeNull();
  });
});
