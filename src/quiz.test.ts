import { describe, expect, it } from 'vitest';
import {
  accuracy,
  checkAnswer,
  choicesFor,
  createQuestion,
  DEFAULT_SETTINGS,
  emptyStats,
  recordAnswer,
  subjectOf,
  type IntervalQuestion,
  type NoteQuestion,
  type QuizSettings,
} from './quiz.js';
import { isWhiteKey, pitchClassName } from './notes.js';
import { INTERVALS } from './intervals.js';

function settings(overrides: Partial<QuizSettings> = {}): QuizSettings {
  return { ...DEFAULT_SETTINGS, intervals: [...DEFAULT_SETTINGS.intervals], ...overrides };
}

/** Deterministic stand-in for Math.random that cycles through fixed values. */
function sequence(values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length]!;
}

function noteQuestion(
  config: QuizSettings,
  random = Math.random,
  previous: number | null = null,
): NoteQuestion {
  const question = createQuestion(config, random, previous);
  if (question.trainer !== 'note-names') throw new Error('expected a note-names question');
  return question;
}

function intervalQuestion(
  config: Partial<QuizSettings> = {},
  random = Math.random,
  previous: number | null = null,
): IntervalQuestion {
  const question = createQuestion(settings({ trainer: 'intervals', ...config }), random, previous);
  if (question.trainer !== 'intervals') throw new Error('expected an intervals question');
  return question;
}

describe('choicesFor', () => {
  it('offers seven naturals plus both spellings of each black key', () => {
    const choices = choicesFor(true);
    expect(choices).toHaveLength(17);
    expect(choices.filter((c) => c.enharmonic)).toHaveLength(10);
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

describe('createQuestion — note names', () => {
  it('draws a note inside the configured range', () => {
    const config = settings({ lowMidi: 60, highMidi: 72 });
    for (let i = 0; i < 200; i++) {
      const question = noteQuestion(config);
      expect(question.midi).toBeGreaterThanOrEqual(60);
      expect(question.midi).toBeLessThanOrEqual(72);
    }
  });

  it('never draws a black key when they are excluded', () => {
    const config = settings({ includeBlackKeys: false });
    for (let i = 0; i < 200; i++) {
      expect(isWhiteKey(noteQuestion(config).midi)).toBe(true);
    }
  });

  it('avoids repeating the previous note', () => {
    const config = settings({ lowMidi: 60, highMidi: 61 });
    for (let i = 0; i < 50; i++) {
      expect(noteQuestion(config, Math.random, 60).midi).toBe(61);
      expect(noteQuestion(config, Math.random, 61).midi).toBe(60);
    }
  });

  it('honours a fixed mode and lets mixed pick both kinds', () => {
    expect(noteQuestion(settings({ mode: 'name-the-key' })).kind).toBe('name-the-key');
    expect(noteQuestion(settings({ mode: 'find-the-note' })).kind).toBe('find-the-note');

    const kinds = new Set(
      Array.from({ length: 200 }, () => noteQuestion(settings({ mode: 'mixed' })).kind),
    );
    expect(kinds).toEqual(new Set(['name-the-key', 'find-the-note']));
  });

  it('is deterministic given a deterministic random source', () => {
    const config = settings({ lowMidi: 60, highMidi: 71, mode: 'mixed', accidentals: 'both' });
    expect(noteQuestion(config, sequence([0, 0.2, 0.8]))).toEqual(
      noteQuestion(config, sequence([0, 0.2, 0.8])),
    );
  });

  it('throws when the settings leave no notes to ask about', () => {
    const config = settings({ lowMidi: 61, highMidi: 61, includeBlackKeys: false });
    expect(() => createQuestion(config)).toThrow(/No notes available/);
  });
});

describe('createQuestion — intervals', () => {
  const span = { lowMidi: 60, highMidi: 83 };

  it('places the target exactly the interval away from the root', () => {
    for (let i = 0; i < 300; i++) {
      const q = intervalQuestion(span);
      const delta = q.target - q.root;
      expect(Math.abs(delta)).toBe(q.interval.semitones);
      expect(delta > 0 ? 'up' : 'down').toBe(q.direction);
    }
  });

  it('keeps both the root and the target on the visible keyboard', () => {
    for (let i = 0; i < 300; i++) {
      const q = intervalQuestion(span);
      for (const midi of [q.root, q.target]) {
        expect(midi).toBeGreaterThanOrEqual(span.lowMidi);
        expect(midi).toBeLessThanOrEqual(span.highMidi);
      }
    }
  });

  it('only asks intervals that are switched on', () => {
    const q = Array.from({ length: 200 }, () =>
      intervalQuestion({ ...span, intervals: ['minor-third'] }),
    );
    expect(new Set(q.map((x) => x.interval.id))).toEqual(new Set(['minor-third']));
    expect(new Set(q.map((x) => Math.abs(x.target - x.root)))).toEqual(new Set([3]));
  });

  it('asks every enabled interval, in both directions', () => {
    const asked = Array.from({ length: 600 }, () => intervalQuestion(span));
    expect(new Set(asked.map((q) => q.interval.id))).toEqual(
      new Set(INTERVALS.map((i) => i.id)),
    );
    expect(new Set(asked.map((q) => q.direction))).toEqual(new Set(['up', 'down']));
  });

  it('uses black keys as roots too — an interval starts wherever it starts', () => {
    const roots = Array.from({ length: 300 }, () => intervalQuestion(span).root);
    expect(roots.some((midi) => !isWhiteKey(midi))).toBe(true);
  });

  it('ignores the note-names black-key setting', () => {
    const roots = Array.from({ length: 300 }, () =>
      intervalQuestion({ ...span, includeBlackKeys: false }).root,
    );
    expect(roots.some((midi) => !isWhiteKey(midi))).toBe(true);
  });

  it('avoids repeating the previous root', () => {
    for (let i = 0; i < 50; i++) {
      expect(intervalQuestion(span, Math.random, 65).root).not.toBe(65);
    }
  });

  it('throws when every interval has been switched off', () => {
    expect(() => createQuestion(settings({ trainer: 'intervals', intervals: [] }))).toThrow(
      /No intervals selected/,
    );
  });

  it('throws when the keyboard is too small for the interval', () => {
    expect(() =>
      createQuestion(
        settings({ trainer: 'intervals', intervals: ['major-third'], lowMidi: 60, highMidi: 62 }),
      ),
    ).toThrow(/too small/);
  });
});

describe('subjectOf', () => {
  it('is the asked note for note names and the root for intervals', () => {
    const note = noteQuestion(settings({ lowMidi: 60, highMidi: 60 }));
    expect(subjectOf(note)).toBe(note.midi);

    const interval = intervalQuestion();
    expect(subjectOf(interval)).toBe(interval.root);
  });
});

describe('checkAnswer — note names', () => {
  const nameTheKey: NoteQuestion = {
    trainer: 'note-names',
    kind: 'name-the-key',
    midi: 61, // C#4
    accidental: 'sharp',
    choices: choicesFor(true),
  };

  const findTheNote: NoteQuestion = { ...nameTheKey, kind: 'find-the-note' };

  it('grades a named key by pitch class', () => {
    expect(checkAnswer(nameTheKey, 1).correct).toBe(true);
    expect(checkAnswer(nameTheKey, 2).correct).toBe(false);
  });

  it('accepts either enharmonic spelling of the same key', () => {
    const cSharpAndDFlat = choicesFor(true).filter((c) => c.pitchClass === 1);
    expect(cSharpAndDFlat).toHaveLength(2);
    for (const choice of cSharpAndDFlat) {
      expect(checkAnswer(nameTheKey, choice.pitchClass).correct).toBe(true);
    }
  });

  it('accepts the right pitch class in any octave', () => {
    expect(checkAnswer(findTheNote, 61).correct).toBe(true);
    expect(checkAnswer(findTheNote, 73).correct).toBe(true); // C#5
    expect(checkAnswer(findTheNote, 49).correct).toBe(true); // C#3
  });

  it('rejects a different pitch class, however close', () => {
    expect(checkAnswer(findTheNote, 62).correct).toBe(false);
  });

  it('sounds the key the student played when they are right', () => {
    expect(checkAnswer(findTheNote, 73)).toMatchObject({
      correct: true,
      correctMidi: 73,
      answeredMidi: 73,
    });
  });
});

describe('checkAnswer — intervals', () => {
  const question: IntervalQuestion = {
    trainer: 'intervals',
    root: 60, // C4
    target: 63, // D#4, a minor third up
    interval: INTERVALS.find((i) => i.id === 'minor-third')!,
    direction: 'up',
  };

  it('accepts only the exact key', () => {
    expect(checkAnswer(question, 63).correct).toBe(true);
    expect(checkAnswer(question, 62).correct).toBe(false);
    expect(checkAnswer(question, 64).correct).toBe(false);
  });

  it('rejects the right pitch class in the wrong octave', () => {
    // An interval is a distance from the root, so D#5 is not a minor third
    // above C4 even though it shares a name with the key that is.
    expect(checkAnswer(question, 75).correct).toBe(false);
  });

  it('rejects the interval measured the wrong way', () => {
    expect(checkAnswer(question, 57).correct).toBe(false); // a minor third down
  });

  it('reports the target and the key played', () => {
    expect(checkAnswer(question, 62)).toMatchObject({
      correct: false,
      correctMidi: 63,
      answeredMidi: 62,
    });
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
});
