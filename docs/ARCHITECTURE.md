# Architecture

## Shape

Local-first, modular monolith in the browser, with optional local services added later.

```
┌───────────────────────────── UI (React) ─────────────────────────────┐
│ Library │ Score Editor │ Academy* │ Improv* │ Compose* │ Studio* │ … │
└────┬────────────┬─────────────────────────────────────────────────────┘
     │ commands   │ view models
┌────▼────────────▼───────────── Application layer ─────────────────────┐
│ EditorSession (cursor, selection, undo/redo)  · ProjectService        │
└────┬──────────────────────────────────────────────────────────────────┘
     │ pure functions, no DOM, no audio
┌────▼──────────────── Domain (src/domain) ─────────────────────────────┐
│ Pitch · Duration · Score/Part/Measure/Event · Instruments · Transpose │
│ Notation helpers (accidental display, beaming) · Validation · Timeline│
└────┬───────────────┬─────────────────┬───────────────┬───────────────┘
     │               │                 │               │
┌────▼─────┐  ┌──────▼───────┐  ┌──────▼──────┐  ┌─────▼──────────┐
│ IO       │  │ Notation     │  │ Audio       │  │ Persistence    │
│ MusicXML │  │ engine       │  │ engine      │  │ Dexie/IndexedDB│
│ MIDI     │  │ (Verovio)    │  │ (Tone.js)   │  │ backup/restore │
└──────────┘  └──────────────┘  └─────────────┘  └────────────────┘
                                   (* = planned)
Later, optional:  Local analysis service (FastAPI + music21, basic-pitch, OMR)
                  AI provider adapter (opt-in, provider-agnostic)
```

## Rules
1. **The domain model is the source of truth.** It is plain, serializable TypeScript data. Verovio only ever sees MusicXML generated *from* the model. Tone.js only sees a timeline generated *from* the model. Either can be replaced without touching the domain.
2. **One timeline.** `domain/timeline.ts` turns a score into timed note events. Playback and MIDI export both use it, so "playback matches the written score" is one property we test once.
3. **Domain operations are pure** (`score → score`). Undo/redo is a stack of immutable snapshots, so undo cannot corrupt data. Structural sharing keeps this cheap.
4. **Measures are always full.** The editor uses the overwrite model that MuseScore users know. A new measure is a whole-measure rest. Entering a note replaces time at the cursor and refills the remainder with rests. Invalid states (an overfull measure) cannot be built through the operations, and `validateScore` checks this.
5. **Concert pitch is stored.** Instruments have `writtenTranspositionSemitones` for display and export. The initial four have 0 (guitar and bass use octave clefs, `G8vb` and `F8vb`, which is standard MusicXML practice).
6. **Modules communicate through the domain and persistence, not through each other.** A library project owns a `Score`. Later modules (improvisation, ear training, studio) reference projects by ID and read the same score.
7. **Local first.** Everything works offline. Any network call (AI, cloud transcription) goes through an explicit adapter with a consent gate.

## Folder layout
```
src/domain/       pure music model and operations (100% unit-tested target)
src/io/           MusicXML export/import, MIDI export
src/engine/       verovio.ts (rendering), audio.ts (playback)
src/persistence/  db.ts (Dexie schema, versions, backup)
src/app/          EditorSession, state hooks
src/ui/           React components and styles
tests/            vitest suites (domain, io round trips, Verovio render integration, db)
docs/             product and architecture docs
```

## Growth path
- **Studio (Phase 6):** a separate `src/studio` domain (sessions, tracks, clips, loops; pure) and `engine/studio.ts` (its own Web Audio context for playback, AudioWorklet capture and latency calibration). The mixdown is computed in TypeScript from the same event plan as playback (TD-024); exports are WAV and a ZIP with a REAPER .rpp. Score playback and the studio do not share a clock yet.
- **Analysis service:** `services/analysis` (FastAPI) behind a `AnalysisProvider` interface. The UI degrades gracefully when it is not running.
- **Desktop:** wrap in Tauri when we need real file access, sidecar processes (Python, Audiveris) or audio-interface work.
