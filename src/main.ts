/** Wires the quiz logic, keyboard and audio engine to the DOM. */

import './style.css';
import { AudioEngine } from './audio.js';
import { describeDelta, INTERVALS, type IntervalId } from './intervals.js';
import { Keyboard } from './keyboard.js';
import { fullNoteName, noteName, pitchClass, pitchClassName } from './notes.js';
import type { Accidental } from './notes.js';
import {
  accuracy,
  checkAnswer,
  createQuestion,
  emptyStats,
  recordAnswer,
  subjectOf,
  type AnswerChoice,
  type IntervalQuestion,
  type NoteQuestion,
  type Question,
  type QuizSettings,
  type Stats,
  type Trainer,
} from './quiz.js';
import { loadBestStreak, loadSettings, saveBestStreak, saveSettings } from './settings.js';

/**
 * How much keyboard is on screen. A user-chosen range meant the keys were
 * stretched at one octave and cramped at five, so the span is fixed instead
 * and only steps down on narrow screens — where three octaves would leave the
 * black keys too thin to hit. The CSS pairs each with an aspect ratio that
 * keeps an individual key the same shape at every size.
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

/** Gap between the two notes of an interval when it is played, in seconds. */
const INTERVAL_MELODY_GAP = 0.38;

function must<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

class App {
  private settings: QuizSettings = loadSettings();
  /** Kept per trainer: mixing interval and note-name accuracy into one number
   *  would say nothing useful about either. */
  private stats: Record<Trainer, Stats> = {
    'note-names': { ...emptyStats(), bestStreak: loadBestStreak('note-names') },
    intervals: { ...emptyStats(), bestStreak: loadBestStreak('intervals') },
  };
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
    trainerToggle: must<HTMLFieldSetElement>('#trainer-toggle'),
    modeToggle: must<HTMLFieldSetElement>('#mode-toggle'),
    settingsToggle: must<HTMLButtonElement>('#settings-toggle'),
    settingsDialog: must<HTMLDialogElement>('#settings-dialog'),
    settingsForm: must<HTMLFormElement>('#settings-form'),
    hints: must<HTMLParagraphElement>('#hints-text'),
    intervalFields: must<HTMLDivElement>('#interval-fields'),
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

    this.buildIntervalFields();
    this.syncSettingsForm();
    this.syncTrainerToggle();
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
    this.el.trainerToggle.addEventListener('change', () => this.applyTrainerToggle());
    this.el.modeToggle.addEventListener('change', () => this.applyModeToggle());
    document.addEventListener('keydown', (event) => this.onKeydown(event));
    window.addEventListener('resize', () => this.onResize());

    // Any interaction is a valid gesture to unlock audio.
    document.addEventListener('pointerdown', () => void this.audio.resume(), { once: true });
    document.addEventListener('keydown', () => void this.audio.resume(), { once: true });

    this.applyViewportSpan();
    this.renderKeyboard();
    this.renderTrainerChrome();
    this.renderStats();
    this.nextQuestion();
  }

  /** Score for whichever trainer is on screen. */
  private get activeStats(): Stats {
    return this.stats[this.settings.trainer];
  }

  // ---------------------------------------------------------------- questions

  private nextQuestion(): void {
    this.clearAdvanceTimer();
    this.answered = false;
    this.lastAnswer = null;

    const previous = this.question;
    // Only carry the previous subject forward within the same trainer.
    const previousSubject =
      previous && previous.trainer === this.settings.trainer ? subjectOf(previous) : null;

    this.question = createQuestion(this.settings, Math.random, previousSubject);
    this.keyboard.clearMarks();
    this.el.feedback.textContent = '';
    this.el.feedback.dataset['tone'] = '';
    this.el.next.classList.add('is-invisible');

    const question = this.question;
    if (question.trainer === 'intervals') {
      this.presentIntervalQuestion(question);
    } else {
      this.presentNoteQuestion(question);
    }

    // Reserved space is only needed for controls that come and go per
    // question; this one tracks a setting, so it leaves the flow entirely.
    this.el.replay.hidden = !this.settings.playPromptAudio;
    if (this.settings.playPromptAudio) {
      this.audio.playNote(subjectOf(question));
    }
  }

  private presentNoteQuestion(question: NoteQuestion): void {
    this.el.subject.classList.remove('prompt__subject--compact');

    if (question.kind === 'name-the-key') {
      this.el.instruction.textContent = 'Which note is this?';
      this.el.subject.textContent = '';
      this.el.subject.hidden = true;
      this.keyboard.mark(question.midi, 'prompt');
      this.keyboard.setInteractive(false);
      this.renderAnswerButtons(question);
      return;
    }

    this.el.instruction.textContent = 'Play this note — any octave.';
    this.el.subject.textContent = noteName(question.midi, { accidental: question.accidental });
    this.el.subject.hidden = false;
    this.el.answers.replaceChildren();
    this.keyboard.setInteractive(true);
  }

  private presentIntervalQuestion(question: IntervalQuestion): void {
    const { interval, direction } = question;
    const arrow = direction === 'up' ? '↑' : '↓';

    this.el.instruction.textContent = `Play the note a ${interval.label} ${direction === 'up' ? 'above' : 'below'} the highlighted key.`;
    this.el.subject.textContent = `${interval.short} ${arrow}`;
    // Interval names are far longer than a note name, so they get their own size.
    this.el.subject.classList.add('prompt__subject--compact');
    this.el.subject.hidden = false;
    this.el.answers.replaceChildren();
    this.keyboard.mark(question.root, 'prompt');
    this.keyboard.setInteractive(true);
  }

  private renderAnswerButtons(question: NoteQuestion): void {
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
    const question = this.question;
    if (this.answered || question?.trainer !== 'note-names') return;
    if (question.kind !== 'name-the-key') return;
    this.grade(pc, accidental);
  }

  private onKeyPress(midi: number): void {
    const question = this.question;
    if (this.answered || !question) return;
    // Both the interval trainer and find-the-note are answered on the keyboard.
    if (question.trainer === 'note-names' && question.kind !== 'find-the-note') return;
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
    this.stats[this.settings.trainer] = recordAnswer(this.activeStats, result.correct);
    saveBestStreak(this.settings.trainer, this.activeStats.bestStreak);
    this.renderStats();

    this.revealOnKeyboard(question, answer, result.correct);
    this.markAnswerButtons(question, answer, result.correct);
    this.el.feedback.textContent = this.feedbackText(question, answer, result.correct, spelling);
    this.el.feedback.dataset['tone'] = result.correct ? 'correct' : 'wrong';

    this.soundAnswer(question, result.correct, result.correctMidi);
    this.el.next.classList.remove('is-invisible');

    if (result.correct) {
      // Correct answers move on by themselves; wrong ones wait so the reveal
      // stays on screen for as long as the user wants it.
      this.advanceTimer = window.setTimeout(() => this.nextQuestion(), AUTO_ADVANCE_MS);
    } else {
      this.el.next.focus();
    }
  }

  private soundAnswer(question: Question, correct: boolean, correctMidi: number): void {
    if (question.trainer === 'intervals') {
      // Play the interval melodically either way — hearing root-then-target is
      // the whole point, and on a miss it is the correction.
      const delay = correct ? 0 : 0.5;
      if (!correct) this.audio.playWrongCue();
      this.audio.playNote(question.root, { delay });
      this.audio.playNote(question.target, { delay: delay + INTERVAL_MELODY_GAP });
      return;
    }

    if (correct) {
      this.audio.playNote(correctMidi);
      return;
    }
    this.audio.playWrongCue();
    this.audio.playNote(question.midi, { delay: 0.42 });
  }

  private revealOnKeyboard(question: Question, answer: number, correct: boolean): void {
    if (question.trainer === 'intervals') {
      // Keep the root lit so the student sees the distance they were asked for,
      // not just the answer in isolation.
      this.keyboard.mark(question.root, 'prompt');
      this.keyboard.mark(question.target, 'correct');
      if (!correct) this.keyboard.mark(answer, 'wrong');
      return;
    }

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
    if (question.trainer !== 'note-names' || question.kind !== 'name-the-key') return;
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
    spelling?: Accidental,
  ): string {
    if (question.trainer === 'intervals') {
      return this.intervalFeedback(question, answer, correct);
    }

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
      const picked = pitchClassName(answer, spelling ?? question.accidental);
      return `Not quite — you picked ${picked}, but that key is ${target}.`;
    }

    const played = pitchClassName(pitchClass(answer), question.accidental);
    return `Not quite — you played ${played}. Every ${target} is highlighted.`;
  }

  private intervalFeedback(question: IntervalQuestion, answer: number, correct: boolean): string {
    const spell = this.settings.accidentals === 'flats' ? 'flat' : 'sharp';
    const root = noteName(question.root, { accidental: spell });
    const target = noteName(question.target, { accidental: spell });
    const way = question.direction === 'up' ? 'up' : 'down';

    if (correct) {
      // Phrased root-to-target rather than "a major 3rd is A", which reads
      // ambiguously when the note itself is A.
      return `Correct — ${root} to ${target} is a ${question.interval.label} ${way}.`;
    }
    // Naming the size of their jump turns a miss into a measurement.
    return `Not quite — that was ${describeDelta(answer - question.root)}. The ${question.interval.label} ${way} from ${root} is ${target}.`;
  }

  private replay(): void {
    void this.audio.resume();
    const question = this.question;
    if (!question) return;

    if (question.trainer === 'intervals') {
      this.audio.playNote(question.root);
      if (this.answered) {
        this.audio.playNote(question.target, { delay: INTERVAL_MELODY_GAP });
      }
      return;
    }
    this.audio.playNote(question.midi);
  }

  // ------------------------------------------------------------------ chrome

  private renderStats(): void {
    const stats = this.activeStats;
    this.el.statAsked.textContent = String(stats.asked);
    this.el.statAccuracy.textContent =
      stats.asked === 0 ? '—' : `${Math.round(accuracy(stats) * 100)}%`;
    this.el.statStreak.textContent = String(stats.streak);
    this.el.statBest.textContent = String(stats.bestStreak);
  }

  private resetScore(): void {
    const trainer = this.settings.trainer;
    this.stats[trainer] = { ...emptyStats(), bestStreak: this.stats[trainer].bestStreak };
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

  /** Show only the chrome that belongs to the active trainer. */
  private renderTrainerChrome(): void {
    const isNoteNames = this.settings.trainer === 'note-names';

    // The key-given / note-given split is a note-names idea; intervals are
    // always answered on the keyboard.
    this.el.modeToggle.hidden = !isNoteNames;
    // The answer menu holds its space between note-names rounds so the page
    // does not jump, but the interval trainer never uses it at all.
    this.el.answers.hidden = !isNoteNames;

    this.el.hints.innerHTML = isNoteNames
      ? '<kbd>A</kbd>–<kbd>G</kbd> answer natural notes · <kbd>Enter</kbd> for the next question'
      : 'Click the key you think it is · <kbd>Enter</kbd> for the next question';

    for (const section of this.el.settingsForm.querySelectorAll<HTMLElement>('[data-trainer]')) {
      section.hidden = section.dataset['trainer'] !== this.settings.trainer;
    }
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

    if (this.answered) {
      this.keyboard.setInteractive(false);
      if (this.lastAnswer) {
        this.revealOnKeyboard(question, this.lastAnswer.value, this.lastAnswer.correct);
      }
      return;
    }

    if (question.trainer === 'intervals') {
      this.keyboard.mark(question.root, 'prompt');
      this.keyboard.setInteractive(true);
      return;
    }

    if (question.kind === 'name-the-key') this.keyboard.mark(question.midi, 'prompt');
    this.keyboard.setInteractive(question.kind === 'find-the-note');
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

    // Letter keys answer with the natural note, in name-the-key rounds only —
    // every other round is answered by clicking a key.
    const question = this.question;
    if (this.answered || question?.trainer !== 'note-names') return;
    if (question.kind !== 'name-the-key' || !/^[a-g]$/i.test(event.key)) return;

    const naturals: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    const pc = naturals[event.key.toLowerCase()];
    if (pc !== undefined) {
      event.preventDefault();
      this.grade(pc);
    }
  }

  // ---------------------------------------------------------------- settings

  private buildIntervalFields(): void {
    this.el.intervalFields.replaceChildren(
      ...INTERVALS.map((interval) => {
        const label = document.createElement('label');
        label.className = 'check';

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.name = 'interval';
        input.value = interval.id;

        const text = document.createElement('span');
        text.textContent = interval.short;

        const size = document.createElement('small');
        size.textContent = `${interval.semitones} semitone${interval.semitones === 1 ? '' : 's'}`;

        label.append(input, text, size);
        return label;
      }),
    );
  }

  private intervalInputs(): HTMLInputElement[] {
    return [...this.el.intervalFields.querySelectorAll<HTMLInputElement>('input[name="interval"]')];
  }

  private syncSettingsForm(): void {
    const fields = this.el.settingsForm.elements;
    (fields.namedItem('accidentals') as HTMLSelectElement).value = this.settings.accidentals;

    for (const key of ['includeBlackKeys', 'sound', 'playPromptAudio', 'showLabels'] as const) {
      (fields.namedItem(key) as HTMLInputElement).checked = this.settings[key];
    }
    for (const input of this.intervalInputs()) {
      input.checked = this.settings.intervals.includes(input.value as IntervalId);
    }
  }

  private applySettingsForm(): void {
    const fields = this.el.settingsForm.elements;

    this.settings.accidentals = (fields.namedItem('accidentals') as HTMLSelectElement)
      .value as QuizSettings['accidentals'];

    for (const key of ['includeBlackKeys', 'sound', 'playPromptAudio', 'showLabels'] as const) {
      this.settings[key] = (fields.namedItem(key) as HTMLInputElement).checked;
    }

    const picked = this.intervalInputs()
      .filter((input) => input.checked)
      .map((input) => input.value as IntervalId);
    // Clearing the last interval would leave nothing to ask, so refuse it and
    // put the checkbox back rather than failing on the next question.
    if (picked.length > 0) this.settings.intervals = picked;
    else this.syncSettingsForm();

    this.audio.enabled = this.settings.sound;
    saveSettings(this.settings);
    this.keyboard.setLabels(
      this.settings.showLabels,
      this.settings.accidentals === 'flats' ? 'flat' : 'sharp',
    );
    this.nextQuestion();
  }

  private syncTrainerToggle(): void {
    for (const input of this.el.trainerToggle.querySelectorAll<HTMLInputElement>('input[name="trainer"]')) {
      input.checked = input.value === this.settings.trainer;
    }
  }

  private applyTrainerToggle(): void {
    const picked = this.el.trainerToggle.querySelector<HTMLInputElement>('input[name="trainer"]:checked');
    if (!picked) return;
    this.settings.trainer = picked.value as Trainer;
    saveSettings(this.settings);
    this.renderTrainerChrome();
    this.renderStats();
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
