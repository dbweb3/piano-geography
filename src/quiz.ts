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
  /**
   * How a black key is spelled when only one name can be shown: find-the-note
   * prompts, and the optional printed key labels. The name-the-key answer menu
   * always offers both spellings, so this does not narrow it.
   */
  accidentals: AccidentalStyle;
  includeBlackKeys: boolean;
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
  mode: 'mixed',
  accidentals: 'sharps',
  includeBlackKeys: true,
  lowMidi: 48, // C3
  highMidi: 83, // B5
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
  /** Buttons offered in the answer menu (name-the-key only). */
  choices: AnswerChoice[];
}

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
  /** For find-the-note, the key the user actually clicked. */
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
 * was pressed) — either spelling of a black key grades the same, since they
 * name one key. For `find-the-note` it is the MIDI number of the key clicked,
 * and any octave counts: the skill being drilled is pitch class against key
 * position, not counting octaves up the keyboard.
 */
export function checkAnswer(question: Question, answer: number): AnswerResult {
  if (question.kind === 'name-the-key') {
    return {
      correct: pitchClass(answer) === pitchClass(question.midi),
      correctMidi: question.midi,
      answeredMidi: null,
    };
  }

  const correct = pitchClass(answer) === pitchClass(question.midi);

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
