# Product Requirements — My Music Lab

## User
An experienced musician returning after about 3 years: violin for about 8 years, guitar, ensembles and orchestras. She reads treble clef fluently, has solid basic harmony and a good relative ear. The app must never default to beginner mode. It must distinguish what she *knows*, what needs *refreshing*, what she can *execute*, what she understands only *theoretically*, and what is *new*.

## Modules and requirements (MoSCoW per module; status kept in STATUS.md)

### 1. Library and arrangements
- **Must:** projects with title, artist/composer, source, genre, key, time signature, tempo, instrumentation, difficulty, structure, notes, versions; MusicXML import/export; MIDI export.
- **Should:** MIDI import; arrangement variants (faithful, simplified, intermediate/advanced, accompaniment, bass line) as named versions; side-by-side comparison of versions.
- **Could:** OMR import (PDF/image) and audio transcription, **always flagged as drafts with confidence**.
- Instruments at launch: violin, guitar (notation + TAB), electric bass (notation + TAB), melodica. Ranges and notation conventions are enforced as warnings.

### 2. Score editor (core)
- **Must:** multiple staves and parts; notes, rests, durations, dots, ties, chords, accidentals, clefs, key and time signatures, barlines; playback of the whole score or a single part (mute/solo); tempo change; undo/redo; export PDF, MusicXML, MIDI, SVG.
- **Should:** dynamics, articulations, slurs, repeats, tempo marks, lyrics, transposition, layout controls.
- The data model is independent of the renderer (ARCHITECTURE rule 1).

### 3. Academy
Modular, not linear. Skill tracking per concept on five dimensions (familiarity, theory, recognition, execution, application). Recommendations come from evidence, not from content consumed. No vanity percentages.

### 4. Improvisation workspace
Key, progression, tempo and style → backing track. Scale/mode overlays that *explain* chord-scale relationships ("the ♭7 of the Mixolydian is the 7th of the V7"). Context exercises (a scale over a blues, a grunge riff, jazz changes). Record yourself.

### 5. Ear training
Intervals, chord qualities, progressions, melodies, bass lines, tonal centre, key, rhythm, sung pitch checking (mic), short dictation. Adaptive. Pitch-memory exercises are offered **without** promising absolute pitch.

### 6. Composition
Start from a melody, progression, riff, bass line, rhythm, improvisation or sound. Sections, tracks, versions, annotations. Suggestions always explain their reasoning and never auto-pop-ify.

### 7. Studio
v1: import phone audio, tracks, trim, arrange, loop, layer, volume and pan, export WAV. Later: interfaces, MIDI controllers, effects, live looping. Bridge to REAPER (TD-007).

### 8. Discovery, profile, assistant
- Daily discovery card with like / dislike / favourite / already known / hide similar. Feedback is scoped (item ≠ artist ≠ genre). Repetition is avoided.
- Editable taste profile with kinds (long-term, current obsession with expiry, curiosity, experimental, dislike). Seeded from the brief, which includes the explicit *don't* weight candombe just because she's Uruguayan; murga = moderate.
- Contextual assistant in Rioplatense Spanish: curious, warm, slightly ironic, analytical, not patronizing. It doesn't fabricate analysis or capabilities. Provider-agnostic and opt-in (TD-009).

## Non-functional
- Local ownership: offline, backup/restore, exportable projects, no YouTube dependency, no uploads without consent.
- Professional workstation UI: dark, dense, keyboard-driven, panels, transport, mixer; no childish gamification.
- Musical correctness is tested (see ROADMAP acceptance criteria).
- A feature counts as done only when its behaviour is implemented and tested. Unimplemented UI is visibly labeled "Planned".
