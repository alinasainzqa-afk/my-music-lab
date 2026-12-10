# Roadmap

Each phase ships something usable. "Done" means the behaviour is implemented **and** covered by tests.

## Phase 0 — Discovery and architecture ✅
Environment inspection, library research, these docs, a Verovio probe (ID preservation confirmed).

## Phase 1+2 (merged) — Core app and first vertical slice ✅
Merged because the slice *is* the core: it proves the domain model, renderer, audio, storage and IO together.
- **Scope:** app shell (dark workstation UI); library (create, open, delete, metadata); score editor (keyboard and mouse note entry, durations, dots, accidentals, rests, chords, delete, octave, undo/redo); multi-part (the 4 instruments); Verovio rendering with click-to-select; playback with mute/solo/volume and a moving highlight; tempo; transposition by interval; named versions; MusicXML export and import; MIDI export; SVG export; PDF through print; JSON backup and restore.
- **Acceptance:** you can create a project, add violin and bass, enter a melody, hear it, save it, reload the page and still have it, and export MusicXML that opens in MuseScore and MIDI that plays the same notes.
- **Tests:** pitch/duration math, measure fill invariants, overwrite entry, accidental display, beaming, transposition spelling, timeline (ties, tempo), MusicXML round trip, Verovio renders the export without errors and the note count matches, MIDI notes equal the timeline, DB save/load/version.
- **Known limits:** single voice per staff, no ties across barlines on input, no tuplets, global key/time, synth timbres.

## Phase 3 — Notation depth and arrangements ✅
- **Done:** automatic split-and-tie across barlines, chord symbols, dynamics (with playback velocity), repeat barlines (expanded in playback/MIDI), guitar/bass TAB with fret assignment, MIDI import as a reviewed draft, a rule-based arranger (bass styles, guitar comping with voice leading, instrument adaptation) that explains every choice.
- **Also done:** slurs, 1st/2nd endings, version compare view, Playwright E2E (Edge).
- **Moved out:** tuplets, lyrics and per-measure key/time changes become notation follow-ups, scheduled when a lesson or arrangement needs them. The music21 service (Python 3.12) moves to Phase 4, where harmonic analysis first needs it.
- **Risk (addressed):** an arrangement generator that is musically mediocre. Mitigation: rule-based and transparent, with every choice explained and editable.

## Phase 4 — Academy and ear training ✅
Skill model (5 dimensions plus evidence plus decay), exercise engine, interval/chord/progression/tonal-centre trainers using the shared audio engine, mic pitch detection for singing, short dictation, note reading in both clefs. The profile is seeded from the brief.
- **Changed:** dictation is answered on an on-screen keyboard (or degree keys), not in the score editor. It is faster for 3–6 notes; editor answers may return for longer dictations.
- **Deferred again:** the music21 service. Nothing in Phase 4 needed it once the drills generate their own material; it is now scheduled with score analysis (Phase 5, or earlier if a lesson needs it).

## Phase 5 — Improvisation and composition ✅

Progression builder (tonal), style-based backing tracks (pattern library per style: blues shuffle, bossa, grunge, jazz swing, son, cumbia), scale/mode overlay with explanations, record over backing tracks (getUserMedia), composition workspace with sections and idea cards linked to scores.
- **Added:** next-chord suggestions by harmonic function, context exercises that log practice to the Academy, imported sounds as ideas, "develop into a project" with an arranged bass line.
- **Not included:** latency compensation for takes and recording → notation (both belong with Studio, Phase 6). The music21 service stays deferred: chord-symbol analysis is in TypeScript; melody analysis needs it.

## Phase 6 — Studio ✅

Audio import (phone formats), clip timeline, trim, loop, layering, mixer, offline WAV render, REAPER `.RPP` + stems export. Evaluate Tauri for file system and latency.
- **Added:** recording on a track with count-in and latency calibration (the Phase 5 gap), fades and clip gain, duplicate/split, loop region playback, protection against deleting recordings a session uses.
- **Tauri:** evaluated and deferred (TD-025).
- **Not included:** live monitoring, effects, interface selection, MIDI controllers, live looping (PRODUCT_REQUIREMENTS "later").

## Phase 7 — Assistant, discovery, recommendations  ← next

Provider adapter with consent and cost display, context builder (project, profile, skills), Rioplatense persona prompt, a curated discovery corpus (local JSON, cited), feedback-scoped recommender.

## Cross-cutting risks
| Risk | Impact | Mitigation |
|---|---|---|
| OMR/transcription accuracy | Wrong scores look authoritative | Draft status, confidence, editor correction flow (TD-010) |
| Browser storage eviction | Data loss | `navigator.storage.persist()`, JSON backup, desktop shell |
| Audio latency on recording | Bad sync for layering | Latency calibration step; record against a click; desktop path later |
| Verovio LGPL | Distribution constraints | Keep it as a dynamically loaded, separable module |
| Scope creep | Nothing finished | Phase gates and STATUS.md |
