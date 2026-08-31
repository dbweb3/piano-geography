/** Wires the quiz logic, keyboard and audio engine to the DOM. */

import './style.css';
import { AudioEngine } from './audio.js';
import { Keyboard } from './keyboard.js';
import { fullNoteName, noteName, pitchClass, pitchClassName } from './notes.js';
import type { Accidental } from './notes.js';
import {
  accuracy,
  checkAnswer,
  createQuestion,
  emptyStats,
  recordAnswer,
  type AnswerChoice,
  type Question,
  type QuizSettings,
  type Stats,
} from './quiz.js';
import { loadBestStreak, loadSettings, saveBestStreak, saveSettings } from './settings.js';

/**
 * How much keyboard is on screen. A user-chosen range meant the keys were
 * stretched at one octave and cramped at five, so the span is fixed instead
 * and only steps down on narrow screens — where three octaves would leave the
 * black keys too thin to hit. Both spans end at B5, and the CSS pairs each
 * with an aspect ratio that keeps an individual key the same shape either way.
 */
const VISIBLE_SPANS = {
  wide: { low: 48, high: 83 }, // C3–B5, three octaves
  medium: { low: 60, high: 83 }, // C4–B5, two octaves
  phone: { low: 60, high: 71 }, // C4–B4, one octave
} as const;

/**
 * Widths at which the span steps down, chosen by how wide a black key ends up:
 * three octaves on a phone leaves them around 16px, too narrow to hit.
 * The matching aspect ratios live in style.css and must move with these.
 */
const MEDIUM_BREAKPOINT = 700;
const PHONE_BREAKPOINT = 480;

function spanForViewport(): { low: number; high: number } {
  const width = window.innerWidth;
  if (width >= MEDIUM_BREAKPOINT) return VISIBLE_SPANS.wide;
  return width >= PHONE_BREAKPOINT ? VISIBLE_SPANS.medium : VISIBLE_SPANS.phone;
}

/** Time to admire a correct answer before moving on, in ms. */
const AUTO_ADVANCE_MS = 950;

function must<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

class App {
  private settings: QuizSettings = loadSettings();
  private stats: Stats = { ...emptyStats(), bestStreak: loadBestStreak() };
  private question: Question | null = null;
  private answered = false;
  private advanceTimer: number | null = null;
  private resizeTimer: number | null = null;
  /** The last graded answer, kept so a re-render can restore the reveal. */
  private lastAnswer: { value: number; correct: boolean } | null = null;

  private readonly audio = new AudioEngine();
  private readonly keyboard: Keyboard;

  private readonly el = {
    instruction: must<HTMLParagraphElement>('#prompt-instruction'),
    subject: must<HTMLParagraphElement>('#prompt-subject'),
    answers: must<HTMLDivElement>('#answers'),
    feedback: must<HTMLParagraphElement>('#feedback'),
    replay: must<HTMLButtonElement>('#replay'),
    next: must<HTMLButtonElement>('#next'),
    reset: must<HTMLButtonElement>('#reset'),
    modeToggle: must<HTMLFieldSetElement>('#mode-toggle'),
    settingsToggle: must<HTMLButtonElement>('#settings-toggle'),
    settingsDialog: must<HTMLDialogElement>('#settings-dialog'),
    settingsForm: must<HTMLFormElement>('#settings-form'),
    statAsked: must<HTMLElement>('#stat-asked'),
    statAccuracy: must<HTMLElement>('#stat-accuracy'),
    statStreak: must<HTMLElement>('#stat-streak'),
    statBest: must<HTMLElement>('#stat-best'),
  };

  constructor() {
    this.keyboard = new Keyboard(must<HTMLDivElement>('#keyboard'), {
      onKeyPress: (midi) => this.onKeyPress(midi),
    });

    this.audio.enabled = this.settings.sound;

    this.syncSettingsForm();
    this.syncModeToggle();
    this.el.next.addEventListener('click', () => this.nextQuestion());
    this.el.replay.addEventListener('click', () => this.replay());
    this.el.reset.addEventListener('click', () => this.resetScore());
    this.el.settingsToggle.addEventListener('click', () => this.openSettings());
    this.el.settingsForm.addEventListener('change', () => this.applySettingsForm());
    this.el.answers.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-pc]');
      if (button) {
        this.onAnswerButton(Number(button.dataset['pc']), button.dataset['acc'] as Accidental);
      }
    });
    this.el.modeToggle.addEventListener('change', () => this.applyModeToggle());
    document.addEventListener('keydown', (event) => this.onKeydown(event));
    window.addEventListener('resize', () => this.onResize());

    // Any interaction is a valid gesture to unlock audio.
    document.addEventListener('pointerdown', () => void this.audio.resume(), { once: true });
    document.addEventListener('keydown', () => void this.audio.resume(), { once: true });

    this.applyViewportSpan();
    this.renderKeyboard();
    this.renderStats();
    this.nextQuestion();
  }

  // ---------------------------------------------------------------- questions

  private nextQuestion(): void {
    this.clearAdvanceTimer();
    this.answered = false;
    this.lastAnswer = null;
    this.question = createQuestion(this.settings, Math.random, this.question?.midi ?? null);
    this.keyboard.clearMarks();
    this.el.feedback.textContent = '';
    this.el.feedback.dataset['tone'] = '';
    this.el.next.classList.add('is-invisible');

    const question = this.question;
    if (question.kind === 'name-the-key') {
      this.el.instruction.textContent = 'Which note is this?';
      this.el.subject.textContent = '';
      this.el.subject.hidden = true;
      this.keyboard.mark(question.midi, 'prompt');
      this.keyboard.setInteractive(false);
      this.renderAnswerButtons(question);
    } else {
      const target = noteName(question.midi, { accidental: question.accidental });
      this.el.instruction.textContent = 'Play this note — any octave.';
      this.el.subject.textContent = target;
      this.el.subject.hidden = false;
      this.el.answers.replaceChildren();
      this.keyboard.setInteractive(true);
    }

    // Reserved space is only needed for controls that come and go per
    // question; this one tracks a setting, so it leaves the flow entirely.
    this.el.replay.hidden = !this.settings.playPromptAudio;
    if (this.settings.playPromptAudio) {
      this.audio.playNote(question.midi);
    }
  }

  private renderAnswerButtons(question: Question): void {
    // Consecutive choices sharing a pitch class are the two names of one black
    // key; they are wrapped together so they read as a single key, two names.
    const groups: AnswerChoice[][] = [];
    for (const choice of question.choices) {
      const last = groups.at(-1);
      if (last && last[0]!.pitchClass === choice.pitchClass) last.push(choice);
      else groups.push([choice]);
    }

    const nodes = groups.map((group) => {
      const buttons = group.map((choice) => this.createAnswerButton(choice));
      if (buttons.length === 1) return buttons[0]!;

      const pair = document.createElement('div');
      pair.className = 'answer-pair';
      pair.append(...buttons);
      return pair;
    });

    this.el.answers.replaceChildren(...nodes);
  }

  private createAnswerButton(choice: AnswerChoice): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'answer';
    button.dataset['pc'] = String(choice.pitchClass);
    button.dataset['acc'] = choice.accidental;
    if (choice.enharmonic) button.dataset['enharmonic'] = 'true';
    button.textContent = pitchClassName(choice.pitchClass, choice.accidental);
    return button;
  }

  // ------------------------------------------------------------------ answers

  private onAnswerButton(pc: number, accidental: Accidental): void {
    if (this.answered || this.question?.kind !== 'name-the-key') return;
    this.grade(pc, accidental);
  }

  private onKeyPress(midi: number): void {
    if (this.answered || this.question?.kind !== 'find-the-note') return;
    this.grade(midi);
  }

  /**
   * `spelling` is the name the student actually chose, which can differ from
   * the question's own spelling now that both are on offer.
   */
  private grade(answer: number, spelling?: Accidental): void {
    const question = this.question;
    if (!question) return;

    void this.audio.resume();
    this.answered = true;
    this.keyboard.setInteractive(false);

    const result = checkAnswer(question, answer);
    this.lastAnswer = { value: answer, correct: result.correct };
    this.stats = recordAnswer(this.stats, result.correct);
    saveBestStreak(this.stats.bestStreak);
    this.renderStats();

    this.revealOnKeyboard(question, answer, result.correct);
    this.markAnswerButtons(question, answer, result.correct);
    this.el.feedback.textContent = this.feedbackText(
      question,
      answer,
      result.correct,
      spelling ?? question.accidental,
    );
    this.el.feedback.dataset['tone'] = result.correct ? 'correct' : 'wrong';

    if (result.correct) {
      this.audio.playNote(result.correctMidi);
      // Correct answers move on by themselves; wrong ones wait so the reveal
      // stays on screen for as long as the user wants it.
      this.advanceTimer = window.setTimeout(() => this.nextQuestion(), AUTO_ADVANCE_MS);
      this.el.next.classList.remove('is-invisible');
    } else {
      this.audio.playWrongCue();
      this.audio.playNote(question.midi, { delay: 0.42 });
      this.el.next.classList.remove('is-invisible');
      this.el.next.focus();
    }
  }

  private revealOnKeyboard(question: Question, answer: number, correct: boolean): void {
    if (question.kind === 'name-the-key') {
      this.keyboard.mark(question.midi, correct ? 'correct' : 'wrong');
      return;
    }

    if (correct) {
      this.keyboard.mark(answer, 'correct');
      return;
    }

    // Light every key that would have been accepted, then the one played, so
    // the wrong key stays legible on top of the correct ones.
    this.keyboard.markPitchClass(pitchClass(question.midi), 'correct');
    this.keyboard.mark(answer, 'wrong');
  }

  private markAnswerButtons(question: Question, answer: number, correct: boolean): void {
    if (question.kind !== 'name-the-key') return;
    for (const button of this.el.answers.querySelectorAll<HTMLButtonElement>('[data-pc]')) {
      const pc = Number(button.dataset['pc']);
      button.disabled = true;
      if (pc === pitchClass(question.midi)) button.dataset['mark'] = 'correct';
      else if (pc === answer && !correct) button.dataset['mark'] = 'wrong';
    }
  }

  private feedbackText(
    question: Question,
    answer: number,
    correct: boolean,
    spelling: Accidental,
  ): string {
    // Octave numbers are left out throughout: the drill is pitch class against
    // key position, and "C♯4" invites counting octaves instead of reading the
    // black-key groups.
    const target = fullNoteName(question.midi, false);

    if (correct) {
      // Name both spellings of a black key, so the equivalence is stated
      // outright rather than left for the student to infer.
      return `Correct — ${target}.`;
    }

    if (question.kind === 'name-the-key') {
      return `Not quite — you picked ${pitchClassName(answer, spelling)}, but that key is ${target}.`;
    }

    const played = pitchClassName(pitchClass(answer), question.accidental);
    return `Not quite — you played ${played}. Every ${target} is highlighted.`;
  }

  private replay(): void {
    void this.audio.resume();
    if (this.question) this.audio.playNote(this.question.midi);
  }

  // ------------------------------------------------------------------ chrome

  private renderStats(): void {
    this.el.statAsked.textContent = String(this.stats.asked);
    this.el.statAccuracy.textContent =
      this.stats.asked === 0 ? '—' : `${Math.round(accuracy(this.stats) * 100)}%`;
    this.el.statStreak.textContent = String(this.stats.streak);
    this.el.statBest.textContent = String(this.stats.bestStreak);
  }

  private resetScore(): void {
    this.stats = { ...emptyStats(), bestStreak: this.stats.bestStreak };
    this.renderStats();
    this.nextQuestion();
  }

  private renderKeyboard(): void {
    this.keyboard.render(this.settings.lowMidi, this.settings.highMidi);
    this.keyboard.setLabels(
      this.settings.showLabels,
      this.settings.accidentals === 'flats' ? 'flat' : 'sharp',
    );
  }

  /** Point the settings at the span this viewport should show. */
  private applyViewportSpan(): boolean {
    const span = spanForViewport();
    if (span.low === this.settings.lowMidi && span.high === this.settings.highMidi) return false;
    this.settings.lowMidi = span.low;
    this.settings.highMidi = span.high;
    return true;
  }

  private onResize(): void {
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    // Phones fire resize as the address bar slides; only a span change matters.
    this.resizeTimer = window.setTimeout(() => {
      this.resizeTimer = null;
      if (!this.applyViewportSpan()) return;
      this.renderKeyboard();
      this.restoreMarks();
    }, 150);
  }

  /**
   * Re-render wipes the key marks, so put back whatever the current question
   * had on screen rather than interrupting it.
   */
  private restoreMarks(): void {
    const question = this.question;
    if (!question) return;

    if (!this.answered) {
      if (question.kind === 'name-the-key') this.keyboard.mark(question.midi, 'prompt');
      this.keyboard.setInteractive(question.kind === 'find-the-note');
      return;
    }

    this.keyboard.setInteractive(false);
    if (this.lastAnswer) {
      this.revealOnKeyboard(question, this.lastAnswer.value, this.lastAnswer.correct);
    }
  }

  private clearAdvanceTimer(): void {
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
  }

  private onKeydown(event: KeyboardEvent): void {
    if (this.el.settingsDialog.open) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;

    if (event.key === 'Enter' || event.key === ' ') {
      if (this.answered) {
        event.preventDefault();
        this.nextQuestion();
      }
      return;
    }

    // Letter keys answer with the natural note in name-the-key mode.
    if (!this.answered && this.question?.kind === 'name-the-key' && /^[a-g]$/i.test(event.key)) {
      const naturals: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
      const pc = naturals[event.key.toLowerCase()];
      if (pc !== undefined) {
        event.preventDefault();
        this.grade(pc);
      }
    }
  }

  // ---------------------------------------------------------------- settings

  private syncSettingsForm(): void {
    const form = this.el.settingsForm;
    const fields = form.elements;
    (fields.namedItem('accidentals') as HTMLSelectElement).value = this.settings.accidentals;

    for (const key of ['includeBlackKeys', 'sound', 'playPromptAudio', 'showLabels'] as const) {
      (fields.namedItem(key) as HTMLInputElement).checked = this.settings[key];
    }
  }

  private applySettingsForm(): void {
    const fields = this.el.settingsForm.elements;

    this.settings.accidentals = (fields.namedItem('accidentals') as HTMLSelectElement)
      .value as QuizSettings['accidentals'];

    for (const key of ['includeBlackKeys', 'sound', 'playPromptAudio', 'showLabels'] as const) {
      this.settings[key] = (fields.namedItem(key) as HTMLInputElement).checked;
    }

    this.audio.enabled = this.settings.sound;
    saveSettings(this.settings);
    this.keyboard.setLabels(
      this.settings.showLabels,
      this.settings.accidentals === 'flats' ? 'flat' : 'sharp',
    );
    this.nextQuestion();
  }

  private syncModeToggle(): void {
    for (const input of this.el.modeToggle.querySelectorAll<HTMLInputElement>('input[name="quizmode"]')) {
      input.checked = input.value === this.settings.mode;
    }
  }

  private applyModeToggle(): void {
    const picked = this.el.modeToggle.querySelector<HTMLInputElement>('input[name="quizmode"]:checked');
    if (!picked) return;
    this.settings.mode = picked.value as QuizSettings['mode'];
    saveSettings(this.settings);
    this.nextQuestion();
  }

  private openSettings(): void {
    this.syncSettingsForm();
    this.el.settingsDialog.showModal();
  }
}

new App();
