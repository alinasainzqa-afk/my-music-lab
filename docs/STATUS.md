# Project Status

_Last updated: 2026-12-10_

## Current phase
**Phase 6: Studio. Complete.** Not included, by decision (see ROADMAP): live input monitoring and effects, audio-interface/ASIO selection, MIDI controllers, recording while looping, and the Tauri desktop shell (evaluated, deferred: TD-025). The REAPER `.rpp` is written from the documented text format and checked structurally in tests, but has not been opened in a real REAPER yet.

Phase 5 is complete; not included there: recording → notation, latency compensation for Improvisation takes (Studio takes are compensated), and the music21 service.

Phases 3 and 4 are complete (Phase 4 with dictation answered on an on-screen keyboard rather than in the score editor).

**UI language:** the whole interface is in Rioplatense Spanish (TD-023). Unit and e2e tests assert the Spanish texts.

## Completed (behaviour implemented and covered by tests, and/or checked in the browser)
| Feature | How it was verified |
|---|---|
| Domain model: pitch (spelled, MIDI), durations (PPQ 960, dots), score/part/measure/event | `tests/domain.test.ts` |
| Always-full measures (overwrite entry, beat-aware rest filling) | unit tests + 60-step random edit test |
| Chords, ties, articulations, ♭/♮/♯, semitone/octave shifts | unit tests, browser |
| **P3** Values that cross the barline are split and tied automatically (beat-aware splitting) | `phase3.test.ts`, `editor.test.ts` (one undo step) |
| Interval transposition with correct spelling and key signature (chord symbols transpose too) | unit tests |
| Derived accidental display (per measure) and beaming by beat group | unit tests |
| Instrument registry: violin, guitar (G8vb), electric bass (F8vb), melodica, with range warnings | unit tests, browser |
| Undo/redo (immutable snapshots, cursor restored, slider coalescing) | `tests/editor.test.ts` |
| **P3** Chord symbols (20 qualities, slash bass, spelled tones), entered with Ctrl+K at the cursor | `phase3.test.ts`, browser |
| **P3** Dynamics pp–ff: engraved, and they drive playback/MIDI velocity until the next marking | `phase3.test.ts`, browser |
| **P3** Repeat barlines (start/end): engraved, expanded in playback and MIDI export | `phase3.test.ts`, browser (playback went m.1 → 2 → 1) |
| **P3** Guitar/bass TAB staff (toggle per part), automatic fret assignment with hand-position tracking, explicit frets when a voicing demands it, "no playable fingering" warnings | `phase3.test.ts` (every fret sounds the written pitch), browser |
| MusicXML 4.0 export/import: now including harmony, dynamics, repeats, TAB staves and frets. Lossless round trip | `io.test.ts`, `phase3.test.ts` |
| Verovio rendering; every event is selectable, including TAB fret numbers | tests (Verovio runs in Node), browser |
| MIDI export from the same timeline as playback | note-for-note equality test |
| **P3** MIDI import as a **draft**: quantized to 16ths, chords/ties rebuilt, spelling from the key signature, instrument guessed, drum track skipped. Every guess is stated; the project shows a draft banner until you mark it reviewed | `phase3.test.ts`, browser |
| **P3** Arranger (rule-based, explained): bass line (roots, root–fifth, eighths, walking with chromatic approach), guitar comping on D-G-B-E with voice leading and TAB (sustained, quarters, off-beats), adapt a part to another instrument by octave | `phase3.test.ts` (valid measures, in range, playable frets, tones in the chord), browser |
| **P3** Slurs (start / extend / remove; no nesting), engraved and round-tripped through MusicXML, with warnings for unclosed slurs | `slurs-voltas.test.ts`, browser |
| **P3** 1st/2nd endings over measure ranges: engraved as brackets, the right ending is played each time (playback and MIDI), warning when a 1st ending has no end-repeat | `slurs-voltas.test.ts`, browser |
| **P3** Version compare: musical diff (by measure and beat: notes, rhythm, dynamics, slurs, chord symbols, repeats/endings, parts, key/meter/tempo) shown beside two colour-coded engravings, with restore | `compare.test.ts`, e2e, browser |
| **P3** End-to-end tests (Playwright on Microsoft Edge): compose → chords → version → arrange → compare → reload → export; split-and-tie with undo; MIDI draft import → reviewed | `npm run test:e2e` (5 passing, incl. the learning and the improvise → compose flows) |
| **P4** Skill model: 21 concepts in 7 areas, five dimensions (familiarity, theory, recognition, execution, application). Each one is built from dated, weighted evidence (drill answer, lesson read, logged practice, self-report), weighted towards recent evidence, and confidence decays with time. Shown as words (strong/fair/weak, "dated") and a status (New, Theory only, To refresh, Developing, Solid), never percentages | `learning.test.ts`, browser |
| **P4** Profile seeded once from the brief (violin ~8 y, guitar, treble clef, basic harmony, relative ear), dated three years back so it reads "to refresh". Self-assessment is editable; learning data can be reset | `learning.test.ts` (incl. concurrent first load), e2e, browser |
| **P4** Recommendations with stated reasons (struggling → refresh → theory only → next step → in progress), merged per drill | `learning.test.ts`, browser |
| **P4** Seven adaptive drills: intervals, chord qualities, scale degrees in a key, progressions (I–IV–V–vi…), melodic dictation, note reading (treble/bass, engraved with Verovio), pitch matching by singing. Each has levels that go up after 10+ answers averaging ≥ 85% and down after 8+ averaging < 50%; items you miss come back more often. Feedback explains the answer and lets you hear what you chose | `learning.test.ts` (every drill × level is musically checked), e2e, browser |
| **P4** Mic pitch detection (YIN) with a cents meter and a hold detector. Analysed in memory in the tab; nothing is recorded, stored or sent | `learning.test.ts` (synthetic tones within 5 cents). Not tested against a real microphone in this environment |
| **P4** Academy: concepts by area with status, per-dimension words, short lessons ("mark as read" moves familiarity only), practice log for instrument skills (labelled self-reported, lower weight) | e2e, browser |
| **P4** Backup v2 includes evidence, drill levels and profile; v1 backups still import | `learning.test.ts` |
| **P5** Tonal harmony model: 17 spelled scales/modes, Roman numerals in major and minor (secondary dominants, borrowed chords, the blues I7), analysis of any chord in a key, transposition that keeps spelling | `harmony.test.ts` (every major/minor key, round trips numeral ↔ chord) |
| **P5** Chord–scale overlay that explains itself: why a scale fits a chord in its key, chord tones, colour tones labelled 9/11/13, avoid notes with the reason; on violin, guitar, bass or keyboard, with names or degrees, following playback | `harmony.test.ts` (every suggested scale contains the chord), browser, e2e |
| **P5** Next-chord suggestions by function (ii→V, deceptive cadence, backdoor ♭VII, plagal, modal interchange…), each with its reason | `harmony.test.ts` |
| **P5** Progression builder: type a symbol or a numeral (Dm7, ii7, V7/V, ♭VII), reorder, lengthen, transpose by changing key | e2e, browser |
| **P5** Backing tracks in six styles (blues shuffle, bossa nova, grunge, jazz swing, son, cumbia): drums, bass and comping generated from the progression, looping, count-in, live tempo, per-part volume/mute. Each style explains what each instrument plays | `styles.test.ts` (every style in three keys: bass notes are the stated chord tone or approach, comping contains the 3rd, clave and tumbao positions, 2:1 swing), browser |
| **P5** Context exercises (pentatonic over a blues, guide tones on ii–V–I, grunge riff, bossa colours, son clave phrasing, cumbia leading tone). Tasks name the right notes in any key; "how did it go" logs self-reported practice to the Academy | `styles.test.ts`, browser |
| **P5** Record yourself over the band (microphone → MediaRecorder): takes stored in this browser, played alone or re-aligned with the band, downloadable, deletable | e2e (fake microphone), `creative.test.ts` |
| **P5** Idea board: text, progression, riff, melody, bass line, rhythm, improvisation and imported sounds (phone audio). Develop a progression into a project (chord symbols, melody staff, optional arranged bass line, repeats), or attach ideas to projects | `form.test.ts`, `creative.test.ts`, e2e |
| **P5** Song form: sections as rehearsal marks (engraved, MusicXML round trip), with notes per section; insert, duplicate, move and delete sections together with their music, chords, repeats and endings; undo in the form view; chords of each section shown with numerals; "jam over it" sends a section to Improvisation | `form.test.ts` (incl. Verovio), e2e |
| **P5** Backup v3 includes ideas and recordings (audio as base64); v1 and v2 still import | `creative.test.ts` |
| **P6** Studio sessions: tracks with clips over recordings (imported, recorded in Improvisation or in the Studio). Move (also to another track), trim both edges, split at the cursor, duplicate, loop a region N times, clip gain and fades; snap to an eighth-note grid; undo/redo; autosaved | `studio.test.ts` (every edit keeps each sample where it was), e2e |
| **P6** Import of phone audio (whatever the browser decodes: m4a/AAC, mp3, wav, ogg/opus, webm, flac), one track per file, waveform overview | e2e (stereo WAV), browser |
| **P6** Mixer: volume, pan (Web Audio StereoPanner law), mute, solo, master; real-time playback from the cursor, loop region (cycle), metronome | `studio.test.ts`, browser |
| **P6** Offline mixdown to WAV (16/24-bit) in TypeScript with the same events, envelopes, gains and pan law as playback; peak and clipping reported | `studio.test.ts` (exact samples), e2e (silence before the clip, tone after, L ≠ R, length) |
| **P6** Bundle for REAPER or any DAW (ZIP): .rpp with one item per clip pass, sources as WAV, a stem per track, the mixdown | `studio.test.ts`, e2e (small session) |
| **P6** Recording on an armed track with a one-bar count-in through an AudioWorklet capture (raw input, no monitoring); the count-in is trimmed and the take is moved back by the measured latency | e2e (fake microphone) |
| **P6** Latency calibration: 8 clicks through the speakers, recorded by the same capture path; median delay, refused when clicks are missing or inconsistent; or set by hand | `studio.test.ts` (synthetic recordings); not yet run with real speakers and microphone |
| **P6** A recording used by a session cannot be deleted (it would go silent); backup v4 includes sessions | `studio.test.ts`, e2e |
| Playback (Tone.js) with highlight, mute/solo/volume/pan, play from cursor (repeat-aware) | browser |
| Local persistence (IndexedDB), autosave, named versions, JSON backup/restore; projects can carry import provenance | tests, browser reload |
| SVG export, PDF via print dialog (A4 engraved pages) | browser |

## Planned modules (visible in the nav rail, clearly marked "Planned")
Assistant/discovery. The taste profile section on the Profile screen is marked "Planned · Phase 7".

## Known limitations
- One voice per staff. No tuplets or lyrics. Key, meter and tempo are global.
- Repeats: start/end plus 1st/2nd endings. Slurs do not nest and don't change playback articulation (legato is not modelled). D.C./D.S./Coda and 3rd+ endings are not supported (dropped with a warning on import).
- Compare works on saved versions of the same project; parts are matched by id, then instrument and name.
- The arranger reads only the chord symbols, not the melody, so it can produce clashes. It says so in its explanation.
- Guitar comping uses the top four (or three) strings only; no full-barre or bass-string voicings yet.
- MIDI import: one tempo and meter (changes are reported, not applied); swing and tuplets are forced onto the 16th grid.
- The meter can only change while the score has no notes.
- Synth timbres, not sampled instruments. PDF goes through the browser's print dialog.
- PDF/image (OMR) and audio transcription are not started (needs the Python 3.12 service).
- Improvisation: the band is synthesized (recognisable, not realistic). Everything is in 4/4 (cumbia is written as two bars of 2/4). Takes are not latency-compensated, so with Bluetooth or a slow audio driver they sit late against the band; use wired headphones. Changing the tempo while recording is allowed, but "play with band" re-aligns at the take's original tempo.
- Composition: melody, riff and rhythm ideas are text, audio or a linked project; there is no notation inside an idea card. Recording → notation is not implemented. Form-view undo lasts for the session (versions in the editor are the durable history).
- Studio: no input monitoring (you hear the mix, not your microphone: use headphones). No effects, no interface/channel selection (the browser's default input, mono), no recording while the loop region cycles. Overlapping clips on one track both sound (no take lanes or crossfades). Sample-accurate positions, but the timeline is in seconds: changing the tempo does not move clips. Latency calibration needs speakers and a microphone that hears them; with Bluetooth the latency can drift and calibration may refuse.
- Exports of several MB: Chromium asks before a second download from the same tab ("download multiple files"). In this e2e environment Edge cancels downloads above a few MB, so the e2e checks the bundle with a short session and the large-file path only in unit tests.
- Learning: singing has been verified only with synthetic signals, not with a real microphone and voice. Instrument execution (violin/guitar/bass) is self-logged: the app does not listen to you play yet. Drill audio uses synth timbres. Dictation is answered on an on-screen keyboard or with degree keys (1–8), not in the score editor. There is no harmonic analysis of your own scores (that needs music21).

## Known bugs
- None open. Found and fixed in Phase 5:
  - Transposing a progression down a half step (E → E♭) produced "E♯♯♯…": the interval was computed in semitones only. It is now measured against the letter distance, with a test.
  - A chord-name cleanup also turned "E♭5" into "Eb5". Removed; the parser reads "m7♭5" directly.
  - Score playback could inherit the backing track's loop setting. It now always switches looping off.

Found and fixed in Phase 4:
  - On first launch two screens could seed the brief's self-report at the same time, so it was stored twice. Seeding now runs inside one transaction, behind a shared promise, with a regression test.
  - Progression answers lost all but the last chosen chord when chosen quickly (stale state). Fixed with a functional update.
  - Interval feedback read "a octave".

Found and fixed in Phase 3:
  - Playwright's `webServer` could not stop Vite on Windows, so e2e runs never exited. The server now starts in-process in a global setup.
  - `@tonejs/midi` 2.0.28 writes invalid key-signature bytes. Our exporter now patches them, with a regression test.
  - Verovio printed "A7sus4(♭7)" because it ignores `print-object` on harmony degrees. The engraver input now omits degrees; exported files keep them.
  - Clicking a TAB fret number on a string other than the first didn't select the chord.
  - The MIDI import message overstated how many notes were "on the grid".

## Technical debt
- Verovio renders on the main thread (fine for songs; move it to a Web Worker for long scores).
- The main JS chunk is about 780 kB. Verovio is a separate lazy WASM chunk.
- E2E covers the main workflows only; playback audio isn't asserted (no audio output in headless runs).
- The e2e server shares Vite's dependency cache with a running dev server. Harmless, but the first page load after an e2e run can be slower.
- Rest filling in compound meters is correct but not always idiomatic.
- Data saved before the Spanish UI (seeded self-assessment notes, part names such as "Bass – root – fifth" in existing projects) keeps its English text; only new data is written in Spanish.

## Architectural decisions
See `TECHNICAL_DECISIONS.md` (TD-001 … TD-025).

## Next recommended tasks
1. Try the Studio with your own phone recordings and instrument: calibrate the latency with speakers, record over an imported take with headphones, and open the REAPER bundle in REAPER to confirm the .rpp.
2. Use the Studio's latency calibration for Improvisation takes too (they still go through MediaRecorder without compensation).
3. Phase 7: assistant (opt-in, with consent and cost shown), discovery card and taste profile.
4. Python 3.12 + music21 service, to analyse melodies in your scores (key, phrase harmony) and to suggest chords for a melody.
5. Try the drills with a real microphone and voice, and tune the hold detector if needed.
6. Notation follow-ups when a lesson or arrangement needs them: tuplets, lyrics, mid-score key/meter changes.
