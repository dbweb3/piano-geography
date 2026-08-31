/** Persistence for quiz settings and the all-time best streak. */

import { DEFAULT_SETTINGS, type QuizSettings } from './quiz.js';

const SETTINGS_KEY = 'piano-geography:settings';
const BEST_STREAK_KEY = 'piano-geography:best-streak';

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

const MODES = new Set(['name-the-key', 'find-the-note', 'mixed']);
const ACCIDENTALS = new Set(['sharps', 'flats', 'both']);

/**
 * Merge stored settings over the defaults, dropping anything that no longer
 * type-checks so an old or hand-edited payload can't break startup.
 */
export function loadSettings(): QuizSettings {
  const raw = readStorage(SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_SETTINGS };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_SETTINGS };

  const stored = parsed as Partial<Record<keyof QuizSettings, unknown>>;
  const settings = { ...DEFAULT_SETTINGS };

  if (typeof stored.mode === 'string' && MODES.has(stored.mode)) {
    settings.mode = stored.mode as QuizSettings['mode'];
  }
  if (typeof stored.accidentals === 'string' && ACCIDENTALS.has(stored.accidentals)) {
    settings.accidentals = stored.accidentals as QuizSettings['accidentals'];
  }
  for (const key of ['includeBlackKeys', 'sound', 'playPromptAudio', 'showLabels'] as const) {
    if (typeof stored[key] === 'boolean') settings[key] = stored[key];
  }
  // lowMidi/highMidi are intentionally not restored. The visible span is now
  // derived from the viewport so key proportions stay constant, and honouring
  // a range saved by an older build would bring back the squashed keyboard.

  return settings;
}

export function saveSettings(settings: QuizSettings): void {
  writeStorage(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadBestStreak(): number {
  const value = Number(readStorage(BEST_STREAK_KEY));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function saveBestStreak(streak: number): void {
  writeStorage(BEST_STREAK_KEY, String(streak));
}
