import { describe, expect, it } from 'vitest';
import {
  accuracy,
  checkAnswer,
  choicesFor,
  createQuestion,
  DEFAULT_SETTINGS,
  emptyStats,
  recordAnswer,
  type Question,
  type QuizSettings,
} from './quiz.js';
import { isWhiteKey, pitchClassName } from './notes.js';

function settings(overrides: Partial<QuizSettings> = {}): QuizSettings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}

/** Deterministic stand-in for Math.random that cycles through fixed values. */
function sequence(values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length]!;
}

describe('choicesFor', () => {
  it('offers seven naturals plus both spellings of each black key', () => {
    const choices = choicesFor(true);
    expect(choices).toHaveLength(17);
    expect(choices.filter((c) => c.enharmonic)).toHaveLength(10);
  });

  it('pairs the two spellings of a black key on the same pitch class', () => {
    const choices = choicesFor(true);
    const cSharpAndDFlat = choices.filter((c) => c.pitchClass === 1);
    expect(cSharpAndDFlat.map((c) => c.accidental)).toEqual(['sharp', 'flat']);
    expect(
      cSharpAndDFlat.map((c) => pitchClassName(c.pitchClass, c.accidental)),
    ).toEqual(['C♯', 'D♭']);
  });

  it('keeps the menu in chromatic order, each pair adjacent', () => {
    const names = choicesFor(true).map((c) => pitchClassName(c.pitchClass, c.accidental));
    expect(names).toEqual([
      'C', 'C♯', 'D♭', 'D', 'D♯', 'E♭', 'E', 'F',
      'F♯', 'G♭', 'G', 'G♯', 'A♭', 'A', 'A♯', 'B♭', 'B',
    ]);
  });

  it('offers only the seven naturals with black keys off', () => {
    const choices = choicesFor(false);
    expect(choices.map((c) => c.pitchClass)).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(choices.every((c) => isWhiteKey(c.pitchClass))).toBe(true);
    expect(choices.some((c) => c.enharmonic)).toBe(false);
  });
});

describe('createQuestion', () => {
  it('draws a note inside the configured range', () => {
    const config = settings({ lowMidi: 60, highMidi: 72 });
    for (let i = 0; i < 200; i++) {
      const question = createQuestion(config);
      expect(question.midi).toBeGreaterThanOrEqual(60);
      expect(question.midi).toBeLessThanOrEqual(72);
    }
  });

  it('never draws a black key when they are excluded', () => {
    const config = settings({ includeBlackKeys: false });
    for (let i = 0; i < 200; i++) {
      expect(isWhiteKey(createQuestion(config).midi)).toBe(true);
    }
  });

  it('avoids repeating the previous note', () => {
    const config = settings({ lowMidi: 60, highMidi: 61 });
    for (let i = 0; i < 50; i++) {
      expect(createQuestion(config, Math.random, 60).midi).toBe(61);
      expect(createQuestion(config, Math.random, 61).midi).toBe(60);
    }
  });

  it('still produces a question when the range holds a single note', () => {
    const config = settings({ lowMidi: 60, highMidi: 60 });
    expect(createQuestion(config, Math.random, 60).midi).toBe(60);
  });

  it('honours a fixed mode and lets mixed pick both kinds', () => {
    expect(createQuestion(settings({ mode: 'name-the-key' })).kind).toBe('name-the-key');
    expect(createQuestion(settings({ mode: 'find-the-note' })).kind).toBe('find-the-note');

    const kinds = new Set(
      Array.from({ length: 200 }, () => createQuestion(settings({ mode: 'mixed' })).kind),
    );
    expect(kinds).toEqual(new Set(['name-the-key', 'find-the-note']));
  });

  it('is deterministic given a deterministic random source', () => {
    const config = settings({ lowMidi: 60, highMidi: 71, mode: 'mixed', accidentals: 'both' });
    const a = createQuestion(config, sequence([0, 0.2, 0.8]));
    const b = createQuestion(config, sequence([0, 0.2, 0.8]));
    expect(a).toEqual(b);
  });

  it('throws when the settings leave no notes to ask about', () => {
    // C4 to E4 with black keys excluded still has notes, so squeeze harder:
    // a range containing only black keys, with black keys turned off.
    const config = settings({ lowMidi: 61, highMidi: 61, includeBlackKeys: false });
    expect(() => createQuestion(config)).toThrow(/No notes available/);
  });
});

describe('checkAnswer', () => {
  const nameTheKey: Question = {
    kind: 'name-the-key',
    midi: 61, // C#4
    accidental: 'sharp',
    choices: choicesFor(true),
  };

  const findTheNote: Question = {
    kind: 'find-the-note',
    midi: 61,
    accidental: 'sharp',
    choices: choicesFor(true),
  };

  it('grades a named key by pitch class', () => {
    expect(checkAnswer(nameTheKey, 1, settings()).correct).toBe(true);
    expect(checkAnswer(nameTheKey, 2, settings()).correct).toBe(false);
  });

  it('accepts either enharmonic spelling of the same key', () => {
    // Both buttons for C♯/D♭ carry pitch class 1, so either grades correct.
    const cSharpAndDFlat = choicesFor(true).filter((c) => c.pitchClass === 1);
    expect(cSharpAndDFlat).toHaveLength(2);
    for (const choice of cSharpAndDFlat) {
      expect(checkAnswer(nameTheKey, choice.pitchClass, settings()).correct).toBe(true);
    }
  });

  it('accepts any octave when the exact octave is not required', () => {
    const config = settings({ requireOctave: false });
    expect(checkAnswer(findTheNote, 73, config).correct).toBe(true); // C#5
    expect(checkAnswer(findTheNote, 49, config).correct).toBe(true); // C#3
    expect(checkAnswer(findTheNote, 74, config).correct).toBe(false); // D5
  });

  it('demands the exact key when the octave is required', () => {
    const config = settings({ requireOctave: true });
    expect(checkAnswer(findTheNote, 61, config).correct).toBe(true);
    expect(checkAnswer(findTheNote, 73, config).correct).toBe(false);
  });

  it('sounds the key the user played when they are right', () => {
    const result = checkAnswer(findTheNote, 73, settings({ requireOctave: false }));
    expect(result).toMatchObject({ correct: true, correctMidi: 73, answeredMidi: 73 });
  });

  it('sounds the target note when they are wrong', () => {
    const result = checkAnswer(findTheNote, 74, settings({ requireOctave: false }));
    expect(result).toMatchObject({ correct: false, correctMidi: 61, answeredMidi: 74 });
  });
});

describe('stats', () => {
  it('starts empty', () => {
    expect(emptyStats()).toEqual({ asked: 0, correct: 0, streak: 0, bestStreak: 0 });
    expect(accuracy(emptyStats())).toBe(0);
  });

  it('tracks streaks and remembers the best one', () => {
    let stats = emptyStats();
    for (const correct of [true, true, true, false, true]) {
      stats = recordAnswer(stats, correct);
    }
    expect(stats).toEqual({ asked: 5, correct: 4, streak: 1, bestStreak: 3 });
    expect(accuracy(stats)).toBeCloseTo(0.8);
  });

  it('resets the streak on a wrong answer without losing the best', () => {
    let stats = recordAnswer(recordAnswer(emptyStats(), true), true);
    stats = recordAnswer(stats, false);
    expect(stats.streak).toBe(0);
    expect(stats.bestStreak).toBe(2);
  });
});
