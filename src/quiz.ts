/**
 * Quiz logic for both trainers. Deliberately free of DOM and audio so it can be
 * unit tested and so the UI layer stays a thin renderer over this state.
 */

import {
  type Accidental,
  type AccidentalStyle,
  isWhiteKey,
  notesInRange,
  pitchClass,
  resolveAccidental,
} from './notes.js';
import {
  ALL_INTERVAL_IDS,
  type Direction,
  INTERVALS,
  type IntervalDef,
  type IntervalId,
  signedSemitones,
} from './intervals.js';

/** The two drills. Each carries its own settings and its own score. */
export type Trainer = 'note-names' | 'intervals';

export type QuizMode = 'name-the-key' | 'find-the-note' | 'mixed';
export type QuestionKind = 'name-the-key' | 'find-the-note';

export interface QuizSettings {
  /** Which drill is on screen. */
  trainer: Trainer;

  // ---- note-names ----------------------------------------------------------
  /** Which direction(s) to drill. `mixed` picks one at random per question. */
  mode: QuizMode;
  includeBlackKeys: boolean;

  // ---- intervals -----------------------------------------------------------
  /** Which intervals are in the pool. Never empty. */
  intervals: IntervalId[];

  // ---- shared --------------------------------------------------------------
  /**
   * How a black key is spelled when only one name can be shown: find-the-note
   * prompts, interval feedback, and the optional printed key labels. The
   * name-the-key answer menu always offers both spellings.
   */
  accidentals: AccidentalStyle;
  /**
   * The stretch of keyboard on screen, which is also the pool questions are
   * drawn from. Set from the viewport rather than by the user, so key
   * proportions stay constant — see VISIBLE_SPANS in main.ts.
   */
  lowMidi: number;
  highMidi: number;
  sound: boolean;
  /** Play the note when the question appears, not just when it is answered. */
  playPromptAudio: boolean;
  /** Print note names on every key — a practice aid, not a quiz aid. */
  showLabels: boolean;
}

export const DEFAULT_SETTINGS: QuizSettings = {
  trainer: 'note-names',
  mode: 'mixed',
  includeBlackKeys: true,
  intervals: [...ALL_INTERVAL_IDS],
  accidentals: 'sharps',
  lowMidi: 48, // C3
  highMidi: 83, // B5
  sound: true,
  playPromptAudio: false,
  showLabels: false,
};

/** Name the highlighted key, or find the named note. */
export interface NoteQuestion {
  trainer: 'note-names';
  kind: QuestionKind;
  /** The note being asked about. */
  midi: number;
  /** Spelling to use for this question's black key, if it is one. */
  accidental: Accidental;
  /** Buttons offered in the answer menu (name-the-key only). */
  choices: AnswerChoice[];
}

/** From the highlighted key, find the key an interval away. */
export interface IntervalQuestion {
  trainer: 'intervals';
  /** The highlighted key the interval is measured from. */
  root: number;
  /** The key that answers it. */
  target: number;
  interval: IntervalDef;
  direction: Direction;
}

export type Question = NoteQuestion | IntervalQuestion;

/**
 * One button in the answer menu. A black key contributes two choices — its
 * sharp name and its flat name — which are equally correct; naming both is the
 * point, so the student learns C♯ and D♭ are one key.
 */
export interface AnswerChoice {
  pitchClass: number;
  accidental: Accidental;
  /** True when this key has a second name, so the UI can pair the buttons. */
  enharmonic: boolean;
}

export interface Stats {
  asked: number;
  correct: number;
  streak: number;
  bestStreak: number;
}

export interface AnswerResult {
  correct: boolean;
  /** The MIDI note the app should sound as the "this is the right answer" cue. */
  correctMidi: number;
  /** The key the student actually clicked, when they clicked one. */
  answeredMidi: number | null;
}

export function emptyStats(): Stats {
  return { asked: 0, correct: 0, streak: 0, bestStreak: 0 };
}

export function accuracy(stats: Stats): number {
  return stats.asked === 0 ? 0 : stats.correct / stats.asked;
}

/**
 * The answer menu, in chromatic order: seven naturals, plus both spellings of
 * each black key when black keys are in play (seventeen buttons in total).
 */
export function choicesFor(includeBlackKeys: boolean): AnswerChoice[] {
  const choices: AnswerChoice[] = [];
  for (let pc = 0; pc < 12; pc++) {
    if (isWhiteKey(pc)) {
      choices.push({ pitchClass: pc, accidental: 'sharp', enharmonic: false });
    } else if (includeBlackKeys) {
      choices.push({ pitchClass: pc, accidental: 'sharp', enharmonic: true });
      choices.push({ pitchClass: pc, accidental: 'flat', enharmonic: true });
    }
  }
  return choices;
}

function pickKind(mode: QuizMode, random: () => number): QuestionKind {
  if (mode === 'mixed') return random() < 0.5 ? 'name-the-key' : 'find-the-note';
  return mode;
}

function pickFrom<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] ?? items[0]!;
}

/** The key a question hangs on, used to avoid asking the same one twice running. */
export function subjectOf(question: Question): number {
  return question.trainer === 'intervals' ? question.root : question.midi;
}

/**
 * Build the next question for whichever trainer is active. `previousSubject` is
 * avoided when the pool is big enough, so the same key is never asked twice in
 * a row.
 */
export function createQuestion(
  settings: QuizSettings,
  random: () => number = Math.random,
  previousSubject: number | null = null,
): Question {
  return settings.trainer === 'intervals'
    ? createIntervalQuestion(settings, random, previousSubject)
    : createNoteQuestion(settings, random, previousSubject);
}

function createNoteQuestion(
  settings: QuizSettings,
  random: () => number,
  previousMidi: number | null,
): NoteQuestion {
  const pool = notesInRange(settings.lowMidi, settings.highMidi, settings.includeBlackKeys);
  if (pool.length === 0) {
    throw new Error('No notes available: check the key range and black-key setting.');
  }

  const candidates =
    pool.length > 1 && previousMidi !== null ? pool.filter((n) => n !== previousMidi) : pool;

  return {
    trainer: 'note-names',
    kind: pickKind(settings.mode, random),
    midi: pickFrom(candidates, random),
    accidental: resolveAccidental(settings.accidentals, random),
    choices: choicesFor(settings.includeBlackKeys),
  };
}

function createIntervalQuestion(
  settings: QuizSettings,
  random: () => number,
  previousRoot: number | null,
): IntervalQuestion {
  const enabled = INTERVALS.filter((i) => settings.intervals.includes(i.id));
  if (enabled.length === 0) {
    throw new Error('No intervals selected: enable at least one.');
  }

  const interval = pickFrom(enabled, random);
  const direction: Direction = random() < 0.5 ? 'up' : 'down';
  const delta = signedSemitones(interval, direction);

  // Only roots whose target also lands on the visible keyboard: the student has
  // to be able to click the answer. Black keys are always eligible as roots —
  // an interval is a distance, and it is measured from wherever it starts.
  const roots = notesInRange(settings.lowMidi, settings.highMidi).filter((midi) => {
    const target = midi + delta;
    return target >= settings.lowMidi && target <= settings.highMidi;
  });
  if (roots.length === 0) {
    throw new Error('The keyboard is too small for that interval.');
  }

  const candidates =
    roots.length > 1 && previousRoot !== null ? roots.filter((m) => m !== previousRoot) : roots;
  const root = pickFrom(candidates, random);

  return { trainer: 'intervals', root, target: root + delta, interval, direction };
}

/**
 * Grade an answer.
 *
 * For `name-the-key` the answer is a pitch class (which button was pressed) —
 * either spelling of a black key grades the same, since they name one key. For
 * `find-the-note` it is the MIDI number of the key clicked, and any octave
 * counts: the skill is pitch class against key position.
 *
 * Intervals are the exception that proves it. There the exact key matters,
 * because an interval is a distance from the root, not a pitch class — a minor
 * third above C4 is E♭4 and nothing else.
 */
export function checkAnswer(question: Question, answer: number): AnswerResult {
  if (question.trainer === 'intervals') {
    return {
      correct: answer === question.target,
      correctMidi: question.target,
      answeredMidi: answer,
    };
  }

  if (question.kind === 'name-the-key') {
    return {
      correct: pitchClass(answer) === pitchClass(question.midi),
      correctMidi: question.midi,
      answeredMidi: null,
    };
  }

  const correct = pitchClass(answer) === pitchClass(question.midi);
  return {
    // Sound the key they clicked when right, so ear and hand agree; otherwise
    // sound the note they were asked for.
    correct,
    correctMidi: correct ? answer : question.midi,
    answeredMidi: answer,
  };
}

export function recordAnswer(stats: Stats, correct: boolean): Stats {
  const streak = correct ? stats.streak + 1 : 0;
  return {
    asked: stats.asked + 1,
    correct: stats.correct + (correct ? 1 : 0),
    streak,
    bestStreak: Math.max(stats.bestStreak, streak),
  };
}
