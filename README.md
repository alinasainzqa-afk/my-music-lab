# My Music Lab

A local-first personal music workstation. It is built in phases; see `docs/ROADMAP.md` and `docs/STATUS.md`.

The interface is in Rioplatense Spanish: notes in solfège (Do, Si♭), chords in American symbols (A7, Dm7), degrees in Roman numerals. See TD-023.

## Run
```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (≈200): domain, editor, MusicXML/MIDI, Verovio rendering, persistence, arranger, diff, learning, harmony, styles, form
npm run test:e2e   # 3 end-to-end workflows in Microsoft Edge (Playwright; no browser download needed)
npm run typecheck  # app + tests + e2e
npm run build
```
Requires Node 20+. Everything runs in the browser. Data lives in this browser's IndexedDB. Use **Library → Backup** to save a copy to disk.

## Score editor shortcuts (MuseScore-like)
| Key | Action |
|---|---|
| A–G | Enter a note at the cursor (key signature applied, nearest octave) |
| Shift + A–G | Add a note above the selected note (chord) |
| 2 3 4 5 6 7 | 32nd, 16th, eighth, quarter, half, whole |
| . | Dot |
| 0 | Rest |
| ↑ / ↓ | Semitone (Ctrl: octave) |
| - = # | Flat, natural, sharp on the selected note |
| + or T | Tie to a new note of the same pitch |
| ← / → | Move the cursor (Alt+↑/↓ changes part) |
| Del | Delete (turns into a rest) |
| Space | Play from the cursor's measure (Shift: from the start) |
| Ctrl+Z / Ctrl+Y | Undo / redo |

Click any note or rest in the score to select it. Shift+click on the on-screen keyboard adds to the chord.

## Layout
`src/domain` (pure music model) · `src/io` (MusicXML, MIDI) · `src/engine` (Verovio, Tone.js) · `src/persistence` (Dexie) · `src/app` (editor state) · `src/ui` (React) · `docs/`.


## Phase 3 shortcuts and tools
- **Ctrl+K**: chord symbol at the cursor (Enter sets it, Tab sets it and moves on, empty text removes it). Accepts C, Am7, F#m7b5, Bb/D, G7sus4, Cmaj7, E°7…
- A value longer than what's left of the measure is split and tied automatically.
- Palette: dynamics (on the selected note), start/end repeat at the cursor's measure.
- Guitar/bass mixer strips: **TAB** toggle.
- Inspector → **Arrange**: bass line, guitar comping, adapt a part to another instrument. Each result is a new part with an explanation (Ctrl+Z removes it).
- Library → **Import MIDI**: creates a draft project with a banner listing what was guessed, until you mark it reviewed.
- **S**: slur from the selected note to the next. On a slur's last note it extends the slur; on its first note it removes it.
- Palette **1.** / **2.**: 1st/2nd ending at the cursor's measure (press on the following measure to extend the bracket). Playback takes the right ending each time.
- Inspector → Versions → **Compare**: side-by-side view of a saved version and the current score (or two versions). Changes are listed by measure and beat and coloured red (before) and green (after); restore from there.

## Phase 4: Academy, ear training, profile
- **Academy**: concepts by area with a status (New, Theory only, To refresh, Developing, Solid) and per-dimension words. "Recommended now" says why. Open a concept for its lesson, evidence and practice log.
- **Ear training**: intervals, chord qualities, scale degrees, progressions, melodic dictation, note reading, pitch matching. **Space** replays, **1–9** answer, **Enter** goes to the next question; **A–G** for note reading; **1–8** (Alt for the octave below) and **Backspace** for dictation. Levels adapt; you can also set them.
- **Pitch matching** uses the microphone after you press Start. It is analysed live in the tab; nothing is recorded or sent.
- **Profile**: background, goals, singing range, clefs, and the editable self-assessment seeded from the brief.

## Phase 5: improvisation and composition
- **Improvisation**: pick a style (blues shuffle, bossa nova, grunge, jazz swing, son, cumbia), a key and a tempo; build the progression by typing chord symbols or numerals (`Dm7`, `ii7`, `V7/V`, `♭VII`) or from the explained "next chord" suggestions. **Space** plays the band (with a one-bar count-in), **R** records you over it. Click a chord to see which scales fit it and why, on violin, guitar, bass or keyboard. The exercises on the left set up a style and a concrete task.
- Takes are recorded from the microphone into this browser only. Use wired headphones.
- **Composition**: the idea board collects progressions and takes saved from Improvisation, text notes and imported sounds. "Develop into a project…" turns a progression into a score (chords, melody staff, optional bass line). The form view marks sections (A, B, Chorus…) in a project; duplicate, move or delete them with their music, and undo.

## Phase 6: Studio
- **Estudio**: import phone recordings (one track per file) or record on the armed track (● next to its name) with a one-bar count-in. Drag clips to move them (also to another track) and their edges to trim; **S** splits at the cursor, **Ctrl+D** duplicates; the inspector sets start, region, repetitions (loops), gain and fades. Volume, pan, mute and solo per track, plus master.
- **Latency**: calibrate once with speakers (8 clicks, ~5 s) or type it in ms; new takes are moved back by it. Use headphones while recording: the microphone is not monitored.
- **Export**: mixdown WAV (16/24-bit, whole session or the loop region), or a ZIP for REAPER with the .rpp, the recordings as WAV, a stem per track and the mixdown. Everything stays in this browser until you download it.
