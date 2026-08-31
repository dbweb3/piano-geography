# Piano Geography

A browser quiz for learning your way around the piano keyboard. It drills the
mapping between a key's *position* and its *name*, in both directions, and
checks every answer by ear as well as on screen.

No build artifacts to host, no audio files to download: the notes are
synthesized in the browser with the Web Audio API.

## The two drills

| Mode | Prompt | You answer by |
| --- | --- | --- |
| **Key given** | A key lights up on the keyboard | Picking the note name from the menu |
| **Note given** | A note name is displayed | Clicking that key in *any* octave |
| **Mixed** | Either of the above, at random | — |

A segmented toggle above the keyboard switches between the three; the choice is
remembered between sessions.

Answering plays the note, so you hear what you just identified. A wrong answer
gets a short buzz, then the note you were actually asked for — the correct key
stays highlighted until you move on.

### Both names of a black key are always on offer

In *Key given* rounds the answer menu lists **seventeen** options, not twelve:
the seven naturals, plus both spellings of each black key as a joined pair —
`C♯ D♭`, `D♯ E♭`, and so on. Either one grades as correct, and the confirmation
names both (*"Correct — D♯5 / E♭5"*), because the fact that the two names
describe one key is part of what there is to learn. The menu ends up mirroring
the keyboard above it: one button per white key, a joined pair per black key.

### Octaves do not count

The quiz is about pitch class against key position, so *Note given* accepts a C
anywhere on the keyboard, and nothing in the interface carries an octave
number — not the prompts, not the feedback, not the keys. Asking for "C4"
specifically would reward counting octaves up from the end of the keyboard,
which is a different (and less useful) skill than seeing a key and knowing it
is a C.

### How much keyboard you see is fixed

The visible span is not a setting. A user-chosen range meant the keys came out
stretched at one octave and cramped at five, so the app picks the span from the
viewport instead and pairs each with a matching aspect ratio, which holds an
individual key at roughly 1:5 — near enough to a real one — at every size:

| Viewport | Span | White keys |
| --- | --- | --- |
| ≥ 700px | C3–B5, three octaves | 21 |
| 480–700px | C4–B5, two octaves | 14 |
| < 480px | C4–B4, one octave | 7 |

Questions are drawn from whatever is on screen, so the pool follows the
keyboard. The breakpoints live in `VISIBLE_SPANS` in `src/main.ts` and their
aspect ratios in `src/style.css`; the two have to move together.

### The keyboard is deliberately unlabelled

There are no octave markers printed on the keys. Finding your place is supposed
to come from reading the **groups of two and three black keys** — that is the
skill being drilled, and a "C4" printed under every C hands it straight over.
If you are still learning the layout, turn on *Print note names on the keys* as
a temporary scaffold, then turn it back off.

## Settings

- **Black keys spelled as** — sharps (C♯), flats (D♭), or a random mix. This
  governs where only one name fits: *Note given* prompts and the printed key
  labels. It does not narrow the answer menu, which always offers both.
- **Include black keys** — turn off to drill the naturals only.
- **Play the note when the question appears** — turns *Key given* into an
  ear-plus-eye exercise, and adds a "Hear it again" button.
- **Print note names on the keys** — a practice aid for when you are still
  learning the layout.

Settings and your best streak persist in `localStorage`.

## Keyboard shortcuts

- <kbd>A</kbd>–<kbd>G</kbd> — answer with that natural note (*Name the key*).
- <kbd>Enter</kbd> or <kbd>Space</kbd> — next question, once the current one is
  answered.

## Running it

```sh
npm install
npm run dev      # dev server with hot reload
```

Other scripts:

```sh
npm test         # unit tests for the note and quiz logic
npm run typecheck
npm run build    # typecheck, then bundle to dist/
npm run preview  # serve the built bundle
```

### Deploying

`npm run build` emits a fully static `dist/` that can be served from anywhere —
no server, no runtime dependencies.

`.github/workflows/deploy.yml` publishes it to GitHub Pages on every push to
`main`. It needs Pages switched on once: **Settings → Pages → Build and
deployment → Source: GitHub Actions**. The site then serves from
`https://dbweb3.github.io/piano-geography/`.

A project site lives under a subpath, which the workflow passes as `BASE_PATH`.
To reproduce that build locally:

```sh
BASE_PATH=/piano-geography/ npm run build && npm run preview
```

Serving from a domain root (a custom domain, or any other static host) needs no
base path at all — plain `npm run build` is correct there.

## How it is put together

Everything is keyed on MIDI note numbers — middle C is 60, A440 is 69 — which
makes octave arithmetic and enharmonic spelling fall out of simple modular
arithmetic.

| File | Responsibility |
| --- | --- |
| `src/notes.ts` | Pitch model: names, octaves, frequencies, parsing |
| `src/quiz.ts` | Question generation, grading, streaks — no DOM, no audio |
| `src/audio.ts` | Web Audio synthesis: additive tones with decaying partials |
| `src/keyboard.ts` | Renders the keyboard and reports key presses |
| `src/settings.ts` | `localStorage` persistence, with validation on read |
| `src/main.ts` | Wires the above to the DOM |

`quiz.ts` and `notes.ts` are deliberately free of browser APIs, which is what
makes them straightforward to unit test — `createQuestion` and
`resolveAccidental` both take an injectable random source.

There are no runtime dependencies.
