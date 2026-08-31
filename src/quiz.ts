/**
 * Quiz logic. Deliberately free of DOM and audio so it can be unit tested and
 * so the UI layer stays a thin renderer over this state.
 */

import {
  type Accidental,
  type AccidentalStyle,
  isWhiteKey,
  notesInRange,
  pitchClass,
  resolveAccidental,
} from './notes.js';

export type QuizMode = 'name-the-key' | 'find-the-note' | 'mixed';
export type QuestionKind = 'name-the-key' | 'find-the-note';

export interface QuizSettings {
  /** Which direction(s) to drill. `mixed` picks one at random per question. */
  mode: QuizMode;
  /** How black keys are spelled in prompts and answer buttons. */
  accidentals: AccidentalStyle;
  includeBlackKeys: boolean;
  /**
   * find-the-note only: whether the exact octave must be clicked, or any key
   * with the right letter counts.
   */
  requireOctave: boolean;
  lowMidi: number;
  highMidi: number;
  sound: boolean;
  /** Play the note when the question appears, not just when it is answered. */
  playPromptAudio: boolean;
  /** Print note names on every key — a practice aid, not a quiz aid. */
  showLabels: boolean;
}

export const DEFAULT_SETTINGS: QuizSettings = {
  mode: 'mixed',
  accidentals: 'sharps',
  includeBlackKeys: true,
  requireOctave: false,
  lowMidi: 48, // C3
  highMidi: 84, // C6
  sound: true,
  playPromptAudio: false,
  showLabels: false,
};

export interface Question {
  kind: QuestionKind;
  /** The note being asked about. */
  midi: number;
  /** Spelling to use for this question's black key, if it is one. */
  accidental: Accidental;
  /** Pitch classes offered as answer buttons (name-the-key only). */
  choices: number[];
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
  /** For find-the-note, the key the user actually clicked. */
  answeredMidi: number | null;
}

export function emptyStats(): Stats {
  return { asked: 0, correct: 0, streak: 0, bestStreak: 0 };
}

export function accuracy(stats: Stats): number {
  return stats.asked === 0 ? 0 : stats.correct / stats.asked;
}

/** Pitch classes offered as answer buttons, in chromatic order. */
export function choicesFor(includeBlackKeys: boolean): number[] {
  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  return includeBlackKeys ? all : all.filter((pc) => isWhiteKey(pc));
}

function pickKind(mode: QuizMode, random: () => number): QuestionKind {
  if (mode === 'mixed') return random() < 0.5 ? 'name-the-key' : 'find-the-note';
  return mode;
}

/**
 * Build the next question. `previousMidi` is avoided when the pool is big
 * enough, so the same note is never asked twice in a row.
 */
export function createQuestion(
  settings: QuizSettings,
  random: () => number = Math.random,
  previousMidi: number | null = null,
): Question {
  const pool = notesInRange(settings.lowMidi, settings.highMidi, settings.includeBlackKeys);
  if (pool.length === 0) {
    throw new Error('No notes available: check the key range and black-key setting.');
  }

  const candidates =
    pool.length > 1 && previousMidi !== null ? pool.filter((n) => n !== previousMidi) : pool;
  const midi = candidates[Math.floor(random() * candidates.length)] ?? candidates[0]!;

  return {
    kind: pickKind(settings.mode, random),
    midi,
    accidental: resolveAccidental(settings.accidentals, random),
    choices: choicesFor(settings.includeBlackKeys),
  };
}

/**
 * Grade an answer. For `name-the-key` the answer is a pitch class (which button
 * was pressed); for `find-the-note` it is the MIDI number of the key clicked.
 */
export function checkAnswer(
  question: Question,
  answer: number,
  settings: QuizSettings,
): AnswerResult {
  if (question.kind === 'name-the-key') {
    return {
      correct: pitchClass(answer) === pitchClass(question.midi),
      correctMidi: question.midi,
      answeredMidi: null,
    };
  }

  const correct = settings.requireOctave
    ? answer === question.midi
    : pitchClass(answer) === pitchClass(question.midi);

  return {
    correct,
    // Sound the key they clicked when right, so ear and hand agree; otherwise
    // sound the note they were asked for.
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
