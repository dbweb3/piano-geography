# Piano Geography

A browser quiz for learning your way around the piano keyboard, and checking
every answer by ear as well as on screen.

There are two trainers, switched with the tabs at the top. Each keeps its own
settings and its own score, because an accuracy figure that blends them would
say nothing useful about either.

| Trainer | The skill |
| --- | --- |
| **Note Names** | A key's position against its name, in both directions |
| **Interval Training** | Distance on the keyboard: a half step, whole step, minor 3rd or major 3rd from a given key |

No build artifacts to host, no audio files to download: the notes are
synthesized in the browser with the Web Audio API.

## Note Names

| Mode | Prompt | You answer by |
| --- | --- | --- |
| **Key given** | A key lights up on the keyboard | Picking the note name from the menu |
| **Note given** | A note name is displayed | Clicking that key in *any* octave |
| **Mixed** | Either of the above, at random | — |

A segmented toggle switches between the three; the choice is remembered between
sessions.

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

### Octaves do not count (in Note Names)

This trainer is about pitch class against key position, so *Note given* accepts
a C anywhere on the keyboard, and nothing in the interface carries an octave
number — not the prompts, not the feedback, not the keys. Asking for "C4"
specifically would reward counting octaves up from the end of the keyboard,
which is a different (and less useful) skill than seeing a key and knowing it
is a C. Interval Training is the deliberate exception, for the reason given
above.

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

## Interval Training

A key lights up and you are asked for the note a given distance from it — *"a
minor 3rd above"*, *"a whole step below"* — which you answer by clicking that
key. Direction is chosen at random for every question, so each interval gets
drilled both ways.

Which intervals appear is up to you: Settings → Interval Training has a
checkbox per interval, and at least one has to stay on.

Answering plays the two notes in sequence, root then target, so the interval
registers as a sound and not only as a distance. On a miss you hear the buzz,
then the interval played correctly. The root stays lit next to the answer on
the reveal, so what you see is the *span*, not an isolated key.

Feedback measures the miss rather than just marking it: click the wrong key and
it tells you how far you actually went — *"that was 7 semitones up"* — before
naming the key you were after.

Two things work differently here, both because an interval is a distance
rather than a name:

- **The exact key counts.** A minor 3rd above C4 is E♭4 and nothing else;
  E♭5 is a different distance. This is the one place octaves matter.
- **Black keys are always eligible as roots**, regardless of the *Include black
  keys* setting, which belongs to Note Names. An interval is measured from
  wherever it starts.

### The keyboard is deliberately unlabelled

There are no octave markers printed on the keys. Finding your place is supposed
to come from reading the **groups of two and three black keys** — that is the
skill being drilled, and a "C4" printed under every C hands it straight over.
If you are still learning the layout, turn on *Print note names on the keys* as
a temporary scaffold, then turn it back off.

## Settings

Scoped to **Note Names**:

- **Include black keys** — turn off to drill the naturals only.

Scoped to **Interval Training**:

- **Which intervals to ask** — a checkbox each for half step, whole step, minor
  3rd and major 3rd. Every enabled interval is asked above and below at random.

Shared by both:

- **Black keys spelled as** — sharps (C♯), flats (D♭), or a random mix. This
  governs where only one name fits: *Note given* prompts and the printed key
  labels. It does not narrow the answer menu, which always offers both.
- **Play the note when the question appears** — turns *Key given* into an
  ear-plus-eye exercise, and adds a "Hear it again" button.
- **Print note names on the keys** — a practice aid for when you are still
  learning the layout.

Settings and each trainer's best streak persist in `localStorage`.

## Keyboard shortcuts

- <kbd>A</kbd>–<kbd>G</kbd> — answer with that natural note (*Key given* rounds
  only; every other round is answered by clicking a key).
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
`https://dbweb3.github.io/piano-geography-note-names/`.

A project site lives under a subpath, which the workflow passes as `BASE_PATH`,
reading the name from `GITHUB_REPOSITORY` so that renaming the repo cannot
break the deployed asset URLs. To reproduce that build locally:

```sh
BASE_PATH=/piano-geography-note-names/ npm run build && npm run preview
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
| `src/intervals.ts` | Interval table, direction, describing a distance |
| `src/quiz.ts` | Question generation, grading, streaks — no DOM, no audio |
| `src/audio.ts` | Web Audio synthesis: additive tones with decaying partials |
| `src/keyboard.ts` | Renders the keyboard and reports key presses |
| `src/settings.ts` | `localStorage` persistence, with validation on read |
| `src/main.ts` | Wires the above to the DOM |

`Question` is a discriminated union over the two trainers, so adding a third
means adding a variant and letting the compiler point at every branch that has
to handle it.

`quiz.ts`, `notes.ts` and `intervals.ts` are deliberately free of browser APIs,
which is what makes them straightforward to unit test — `createQuestion` and
`resolveAccidental` both take an injectable random source.

There are no runtime dependencies.
