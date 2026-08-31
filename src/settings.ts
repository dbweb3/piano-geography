/** Persistence for quiz settings and each trainer's best streak. */

import { normalizeIntervalIds } from './intervals.js';
import { DEFAULT_SETTINGS, type QuizSettings, type Trainer } from './quiz.js';

const SETTINGS_KEY = 'piano-geography:settings';
const BEST_STREAK_PREFIX = 'piano-geography:best-streak';
/** Written before the app had two trainers; read once as the note-names score. */
const LEGACY_BEST_STREAK_KEY = 'piano-geography:best-streak';

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // Private browsing or blocked storage: fall back to defaults.
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not worth surfacing; the app works fine without persistence.
  }
}

const TRAINERS = new Set<string>(['note-names', 'intervals']);
const MODES = new Set(['name-the-key', 'find-the-note', 'mixed']);
const ACCIDENTALS = new Set(['sharps', 'flats', 'both']);

/**
 * Merge stored settings over the defaults, dropping anything that no longer
 * type-checks so an old or hand-edited payload can't break startup.
 */
export function loadSettings(): QuizSettings {
  const raw = readStorage(SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_SETTINGS, intervals: [...DEFAULT_SETTINGS.intervals] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_SETTINGS, intervals: [...DEFAULT_SETTINGS.intervals] };
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { ...DEFAULT_SETTINGS, intervals: [...DEFAULT_SETTINGS.intervals] };
  }

  const stored = parsed as Partial<Record<keyof QuizSettings, unknown>>;
  const settings: QuizSettings = { ...DEFAULT_SETTINGS, intervals: [...DEFAULT_SETTINGS.intervals] };

  if (typeof stored.trainer === 'string' && TRAINERS.has(stored.trainer)) {
    settings.trainer = stored.trainer as Trainer;
  }
  if (typeof stored.mode === 'string' && MODES.has(stored.mode)) {
    settings.mode = stored.mode as QuizSettings['mode'];
  }
  if (typeof stored.accidentals === 'string' && ACCIDENTALS.has(stored.accidentals)) {
    settings.accidentals = stored.accidentals as QuizSettings['accidentals'];
  }
  for (const key of ['includeBlackKeys', 'sound', 'playPromptAudio', 'showLabels'] as const) {
    if (typeof stored[key] === 'boolean') settings[key] = stored[key];
  }
  if (Array.isArray(stored.intervals)) {
    const intervals = normalizeIntervalIds(stored.intervals.filter((v) => typeof v === 'string'));
    // An empty list would leave the interval trainer with nothing to ask.
    if (intervals.length > 0) settings.intervals = intervals;
  }

  // lowMidi/highMidi are intentionally not restored. The visible span is now
  // derived from the viewport so key proportions stay constant, and honouring
  // a range saved by an older build would bring back the squashed keyboard.

  return settings;
}

export function saveSettings(settings: QuizSettings): void {
  writeStorage(SETTINGS_KEY, JSON.stringify(settings));
}

function bestStreakKey(trainer: Trainer): string {
  return `${BEST_STREAK_PREFIX}:${trainer}`;
}

export function loadBestStreak(trainer: Trainer): number {
  const stored = readStorage(bestStreakKey(trainer));
  // Before the trainers split there was one unnamespaced score; it was the
  // note-names one, so let it carry over rather than resetting the student.
  const raw = stored ?? (trainer === 'note-names' ? readStorage(LEGACY_BEST_STREAK_KEY) : null);
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function saveBestStreak(trainer: Trainer, streak: number): void {
  writeStorage(bestStreakKey(trainer), String(streak));
}
