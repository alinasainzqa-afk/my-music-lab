# Technical Decisions (ADR log)

### TD-001 — TypeScript, browser-first, local-first
**Decision:** The core app is a Vite + React + TS web app with IndexedDB storage. No backend is required.
**Why:** Notation (Verovio WASM), playback (Web Audio) and storage all run well in the browser. The local Python is 3.8 (end of life), so a Python core would also need an environment upgrade before anything is usable.
**Trade-off:** The heavy analysis tools (music21, basic-pitch, OMR) are Python or Java. They come in later as an *optional* local service. Browser storage can be evicted, which is mitigated by backup/restore to JSON files (done) and a desktop shell later.

### TD-002 — Verovio as the notation engine, fed MusicXML generated from our model
**Why:** Professional engraving without writing a layout engine. MusicXML is the interchange format we have to support anyway. Verovio keeps note `id`s, which enables click-to-select.
**Trade-off:** Re-rendering the whole score on each edit costs about 10–60 ms for short scores. Fine for songs. Long orchestral scores will need per-page rendering (Verovio supports pages).
**Rejected:** VexFlow (we would have to build layout), OSMD (viewer-oriented), LilyPond (batch only).

### TD-003 — Overwrite-model editing with always-full measures
**Why:** This is how MuseScore and Dorico input works. It keeps every measure valid by construction.
**Trade-off:** Insert mode (shifting later notes) is not in v1. A note longer than the remaining measure time is split at the barline and tied (Phase 3).

### TD-004 — Concert-pitch storage
**Why:** Analysis, playback and arrangement work in sounding pitch. Written transposition is a display and export concern.

### TD-005 — Single timeline for playback and MIDI
**Why:** It guarantees that what you hear equals what you export. It is tested directly.

### TD-006 — Synth timbres for v1 playback
Tone.js synths are tuned per instrument. They are **not** realistic instrument sounds. Sampled instruments (for example FluidR3/MuseScore General SF2 → per-note samples, both MIT-licensed soundfonts) are planned, and it is labeled in the UI.

### TD-007 — Studio: build a small web studio, interoperate with REAPER instead of embedding a DAW
- **REAPER**: excellent and cheap, but closed source. It can't be embedded. It *can* be driven by ReaScript or OSC, and it reads standard WAV and MIDI files and `.RPP` text projects.
- **Ardour**: GPL-2. Embedding would force the GPL on the app. Not usable as a library. It interoperates through files and OSC.
- **Decision:** v1 studio = Web Audio (import phone recordings, trim, loop, layer, volume/pan, offline mixdown to WAV). Add **export to REAPER** (`.RPP` plus stems) as the bridge for serious production. Re-evaluate a native audio engine (Tauri plus cpal or JUCE) only when low-latency live monitoring with an interface is actually needed.

### TD-008 — PDF export via the print pipeline in v1
The browser prints the Verovio SVG to PDF (vector, real engraving). Direct PDF file generation (svg2pdf.js) is planned. It is labeled as "PDF (print dialog)".

### TD-009 — AI assistant behind a provider adapter, opt-in
Interface: `AssistantProvider.chat(context, messages)`. The context includes the current score as MusicXML or a summary, the profile and skill states. Default off. The key is stored locally. Costs are per token, roughly cents per conversation with mid-tier models. The assistant must label anything it did not compute from real data (analysis claims are checked against music21 where possible).

### TD-010 — Uncertainty is first-class for transcription and OMR
Any imported score from audio, image or PDF gets `provenance: {source, method, confidence}` and is opened read-only as a "draft" until accepted.


## TD-011 — TAB is a view of the notation, with optional explicit frets
Pitches stay the source of truth. Frets are derived (shortest hand movement, span ≤ 4 frets) unless a note stores `frets`. The arranger stores them so its voicings appear exactly as chosen. Imported frets are kept only where they differ from the derived ones. Transposition drops explicit frets, since they would no longer match.

## TD-012 — Repeats are expanded in one place
`playbackOrder()` turns written measures into a play order. The timeline, and therefore playback, highlight and MIDI export, uses that order, so they cannot disagree. Only simple start/end repeats are modelled. Voltas and jumps are refused on import with a warning rather than played wrongly.

## TD-013 — The arranger is rule-based and must explain itself
Bass, comping and adaptation are deterministic rules over chord symbols (and instrument ranges), not ML. Each run returns an explanation shown in the inspector, lands as a new part, and is one undo step. Hidden "magic" would be unverifiable, and the explanations double as teaching material for the Academy.

## TD-014 — Version diff compares music, not ids
Editing replaces event ids, so the diff aligns events by onset within each measure and compares their musical content (pitches, value, tie, slur, dynamic, articulations). Parts match by id, then by instrument and name. The output is phrased the way a musician would say it ("m.3 beat 2: E5 → F♯5") and drives the red/green colouring in the side-by-side engravings.

## TD-015 — E2E runs on the system's Edge with an in-process dev server
Playwright drives the installed Microsoft Edge (`channel: 'msedge'`), so no browser download is needed. A `chromium` project exists for machines without Edge. Vite starts through its API in `e2e/global-setup.ts`: Playwright's `webServer` could not stop the Vite process on Windows, so runs never exited.

## TD-016 — Skills are derived from evidence, shown in words
**Decision:** store only dated evidence ({concept, dimension, score 0–1, weight, source}); compute level (recency-weighted, 30-day half-life relative to the newest evidence) and confidence (amount × decay, 120-day half-life) on read. Show words and a status, not percentages.
**Why:** an experienced musician returning after a break is neither "new" nor "solid". Old evidence should still count, but it needs a refresh. A few dozen answers can't support a precise percentage, and the brief rules out vanity numbers. Keeping raw evidence lets the model change without migrating data.
**Weights:** drill answer .25, logged practice .5, lesson 1 (familiarity only), self-report 2.

## TD-017 — Adaptive drill levels with simple, stated rules
**Decision:** each drill has fixed levels; up after 10+ answers averaging ≥ .85, down after 8+ below .5; items answered wrongly are picked more often. Generators are seedable (mulberry32), so every drill × level is musically checked in unit tests.
**Why:** predictable and explainable, unlike a hidden IRT/Elo model, and good enough until there is real usage data.

## TD-018 — Microphone audio is analysed locally and never stored
**Decision:** pitch detection (YIN) runs on an AnalyserNode buffer in the tab, with browser echo cancellation, noise suppression and AGC turned off. No recording, no upload, and the UI says so.
**Why:** the brief requires explicit consent for any upload of personal recordings. Here there is nothing to upload.

## TD-019 — Harmony is spelled and analysed in TypeScript
**Decision:** scales, numerals and chord–scale choices are built from intervals (letter steps + semitones) in `domain/harmony.ts`, not from pitch-class sets, and run in the browser.
**Why:** a musician reading the overlay needs B♭ in F major and E♯ in F♯ major, not "A♯" or "F". Chord symbols already carry spelling, so analysing them needs no Python service; music21 remains the plan for analysing melodies.

## TD-020 — Backing tracks are generated rules, not loops or samples
**Decision:** each style is a small pure generator (drums, bass, comping) over the progression, in ticks, with its rules written down in the UI. Synthesized drums.
**Why:** the band follows any progression, key and tempo; every note is testable (bass role, comping contains the 3rd, clave positions, swing ratio); no third-party sample licences or downloads. Cost: it sounds like a practice band, which the UI says.

## TD-021 — Takes stay in the browser; no latency compensation yet
**Decision:** MediaRecorder with echo cancellation, noise suppression and AGC off; the blob goes to IndexedDB and into backups (base64). The take stores the offset from recording start to the first downbeat, used to re-align it with the band.
**Why:** the brief rules out uploads without consent; there is nothing to upload. Round-trip latency calibration needs a loopback measurement and belongs with the Studio (Phase 6).

## TD-022 — Song form lives in the score as rehearsal marks
**Decision:** sections are `Score.sections` (name, start measure, note), each running to the next. Inserting, deleting, copying and reordering measures move every measure-indexed mark (chords, repeats, endings, sections) through one mapping.
**Why:** the form is engraved and exported (MusicXML `<rehearsal>`), and moving a chorus moves its music, not just a label. A separate "arrangement" timeline would drift from the score.

## TD-023 — The UI is in Rioplatense Spanish, with solfège for notes and American symbols for chords
**Decision:** every user-facing string (screens, explanations, drill prompts, validation and import messages, concept lessons) is Rioplatense Spanish (voseo), written in place without an i18n layer. Single notes in prose and on instruments use solfège via `nota()` / `notaOct()` in `domain/chords.ts` (Do, Si♭3, "escala de blues de La", "la ♭7 (Si♭)"). Chord symbols stay American (A7, Dm7, Bm7♭5) via `chordName`/`pcName`; degrees are Roman numerals; established terms stay as musicians say them (swing, shuffle, voicing, walking). Measure is abbreviated "c."; interval abbreviations are Spanish (2m, 3M, 4J, TT, 5J…).
**Why:** it is how the user reads and talks about music, and it matches cifrado americano on lead sheets. Internal ids (interval ids, drill item keys such as `treble:C4`, reading answers A–G, style and scale ids, MusicXML) stay letter-based and English so stored history, backups and exports are unaffected. Cost: no second language without extracting strings first; text already saved before the change (seeded self-assessment notes, part names in old projects) stays as it was written.

## TD-024 — The studio is a seconds-based clip model mixed by one plan
**Decision:** sessions are tracks of clips (source recording, start, region offset/length, loop count, gain, fades) in seconds, in `src/studio` (pure). `planSession` turns them into events with gain envelopes; real-time playback schedules those events on its own Web Audio context (source → clip gain → stereo track bus → StereoPanner → master), and the WAV export mixes the same events in TypeScript with the StereoPanner formula from the Web Audio spec. Recordings are the existing Take pool; sessions reference them by id.
**Why:** one plan means the export sounds like playback, and the TypeScript mixer is unit-tested sample by sample in Node (OfflineAudioContext is not available there). Seconds, not ticks: phone recordings have no tempo; the grid is only for snapping. A separate context keeps the studio's capture clock independent from Tone.js.
**Cost:** clips don't follow tempo changes; the mixer runs on the main thread (fine for songs, a Worker later for long sessions).

## TD-025 — Tauri: evaluated, not adopted yet
**Decision:** stay in the browser for Phase 6. Recording uses an AudioWorklet capture on the same clock as playback, plus a measured round-trip latency; exports are downloads (WAV, ZIP with the .rpp and media).
**Why:** what Tauri would add (file-system access to a REAPER project folder, ASIO/WASAPI-exclusive low latency, a stable storage location) doesn't block any v1 Studio feature; the measured-latency approach aligns takes in the browser. It would add a Rust toolchain, signing and an installer for one user. Revisit when one of these is needed: monitoring through effects with low latency, multi-channel interfaces, writing directly into a REAPER project, or browser storage eviction becoming a real problem.
