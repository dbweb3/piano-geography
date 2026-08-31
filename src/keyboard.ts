/**
 * Renders an interactive piano keyboard. White keys sit in a flex row; black
 * keys are overlaid on top, positioned at the seams between them.
 */

import { isBlackKey, isWhiteKey, noteName, octaveOf, pitchClass } from './notes.js';
import type { Accidental } from './notes.js';

export type KeyMark = 'prompt' | 'correct' | 'wrong';

export interface KeyboardCallbacks {
  onKeyPress(midi: number): void;
}

/** Widen a range so it starts and ends on a white key. */
export function normalizeRange(low: number, high: number): [number, number] {
  let lo = low;
  let hi = high;
  if (isBlackKey(lo)) lo -= 1;
  if (isBlackKey(hi)) hi += 1;
  return [lo, hi];
}

export class Keyboard {
  private readonly root: HTMLElement;
  private readonly callbacks: KeyboardCallbacks;
  private keyElements = new Map<number, HTMLButtonElement>();
  private interactive = true;
  private labels = false;
  private accidental: Accidental = 'sharp';

  constructor(root: HTMLElement, callbacks: KeyboardCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    // One delegated listener rather than one per key.
    this.root.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-midi]');
      if (!target || !this.interactive) return;
      this.callbacks.onKeyPress(Number(target.dataset['midi']));
    });
  }

  render(low: number, high: number): void {
    const [lo, hi] = normalizeRange(low, high);

    const whites: number[] = [];
    const blacks: number[] = [];
    for (let midi = lo; midi <= hi; midi++) {
      (isWhiteKey(midi) ? whites : blacks).push(midi);
    }

    const whiteIndex = new Map(whites.map((midi, index) => [midi, index]));
    const whiteWidth = 100 / whites.length;
    const blackWidth = whiteWidth * 0.62;

    this.root.replaceChildren();
    this.keyElements.clear();

    const whiteLayer = document.createElement('div');
    whiteLayer.className = 'keyboard__whites';
    for (const midi of whites) {
      whiteLayer.append(this.createKey(midi, 'white'));
    }

    const blackLayer = document.createElement('div');
    blackLayer.className = 'keyboard__blacks';
    for (const midi of blacks) {
      const key = this.createKey(midi, 'black');
      // Sits on the seam after the white key directly below it.
      const index = whiteIndex.get(midi - 1) ?? 0;
      key.style.left = `${(index + 1) * whiteWidth - blackWidth / 2}%`;
      key.style.width = `${blackWidth}%`;
      blackLayer.append(key);
    }

    this.root.append(whiteLayer, blackLayer);
    this.refreshLabels();
  }

  private createKey(midi: number, kind: 'white' | 'black'): HTMLButtonElement {
    const key = document.createElement('button');
    key.type = 'button';
    key.className = `key key--${kind}`;
    key.dataset['midi'] = String(midi);
    key.setAttribute('aria-label', noteName(midi, { withOctave: true }));

    const label = document.createElement('span');
    label.className = 'key__label';
    key.append(label);

    // Mark every C so the eye has an anchor, the way the black-key groups do.
    if (pitchClass(midi) === 0) {
      const anchor = document.createElement('span');
      anchor.className = 'key__anchor';
      anchor.textContent = `C${octaveOf(midi)}`;
      key.append(anchor);
    }

    this.keyElements.set(midi, key);
    return key;
  }

  /** Show or hide the note name printed on every key. */
  setLabels(show: boolean, accidental: Accidental = this.accidental): void {
    this.labels = show;
    this.accidental = accidental;
    this.refreshLabels();
  }

  private refreshLabels(): void {
    for (const [midi, key] of this.keyElements) {
      const label = key.querySelector<HTMLElement>('.key__label');
      if (!label) continue;
      label.textContent = this.labels ? noteName(midi, { accidental: this.accidental }) : '';
    }
    this.root.classList.toggle('keyboard--labelled', this.labels);
  }

  setInteractive(interactive: boolean): void {
    this.interactive = interactive;
    this.root.classList.toggle('keyboard--locked', !interactive);
    for (const key of this.keyElements.values()) {
      key.disabled = !interactive;
    }
  }

  mark(midi: number, mark: KeyMark): void {
    const key = this.keyElements.get(midi);
    if (key) key.dataset['mark'] = mark;
  }

  /** Mark every key sharing a pitch class, for octave-agnostic answers. */
  markPitchClass(pc: number, mark: KeyMark): void {
    for (const [midi, key] of this.keyElements) {
      if (pitchClass(midi) === pc) key.dataset['mark'] = mark;
    }
  }

  clearMarks(): void {
    for (const key of this.keyElements.values()) {
      delete key.dataset['mark'];
    }
  }

  has(midi: number): boolean {
    return this.keyElements.has(midi);
  }

  /** Every MIDI note currently drawn, low to high. */
  renderedNotes(): number[] {
    return [...this.keyElements.keys()].sort((a, b) => a - b);
  }
}
