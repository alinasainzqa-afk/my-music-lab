# Music Domain Model

Code: `src/domain/`. All types are JSON-serializable.

## Pitch
`{ step: 'C'|'D'|'E'|'F'|'G'|'A'|'B', alter: -2..2, octave: number }` with scientific octave numbering (middle C = C4 = MIDI 60).
Spelling is kept: F♯4 and G♭4 are different pitches with the same MIDI number. This matters for transposition, analysis and correct engraving.

## Duration
`{ type: 'whole'|'half'|'quarter'|'eighth'|'16th'|'32nd', dots: 0|1|2 }`, measured in **ticks** with `PPQ = 960` per quarter note. Every value up to a double-dotted 32nd is an integer. Tuplets are planned (`tuplet?: {actual, normal}`). The tick math already uses rational-friendly PPQ.

## Score hierarchy
```
Project ─ id, title, artist/composer, genre, source, notes, tags, timestamps
  └ Score ─ title, composer, tempoBpm, keyFifths (-7..7), mode, timeSig {beats, beatType}
       └ Part[] ─ id, instrumentId, name, volume, pan, muted, solo
            └ Measure[] ─ id, events[]
                 └ Event = Note { pitches[] (1 = single note, >1 = chord), duration, tieToNext?,
                                  articulations?, dynamic? }
                         | Rest { duration }
ScoreVersion ─ id, projectId, label, createdAt, score snapshot   (arrangement and version history)
```
Every part has the same number of measures. Key, time signature and tempo are global in v1. Per-measure changes are planned (`Measure.attributes?`).

## Instruments (`domain/instruments.ts`)
| id | Clef | Sounding range (practical) | Notes |
|---|---|---|---|
| violin | G | G3 – E7 | Bowing and fingering are planned annotations. |
| guitar | G8vb | E2 – B5 (standard tuning, 19+ frets) | Tablature is planned (Verovio supports TAB staves). |
| bass | F8vb | E1 – G4 (4-string) | |
| melodica | G | F3 – F6 (37-key) | Breath marks are planned. |

New instruments are a data entry: clef, range, written transposition, playback patch, staff type.

## Invariants (checked by `validateScore`, covered by tests)
- The sum of event ticks in every measure equals `timeSig` capacity.
- All parts have equal measure counts.
- Notes outside an instrument's range are *warnings*, not errors. You may write them on purpose.
- IDs are unique across the score.

## Derived (never stored)
- **Accidental display**: computed per measure from the key signature and the accidentals already used earlier in that measure.
- **Beaming**: computed by beat groups (quarter-note beats in simple meters, dotted-quarter beats in compound meters).
- **Timeline**: `{partId, midi, startTick, durationTicks, velocity, eventId}[]`, with ties merged.

## Musician profile model (Phase 1, documented now)
The skill state is **per concept and per dimension**, not a single percentage:
`familiarity | theory | recognition | execution | application`, each with `evidence[]` (exercise results with dates) and a confidence that decays with time since the last evidence. Reading a lesson moves only `familiarity`. Taste is stored as weighted facets with a `kind`: `long_term | current_obsession (expires) | curiosity | experimental | dislike`, and a scope `item | artist | genre`. Disliking one song never writes a genre-level dislike.


## Phase 3 additions
- `Score.chords: ChordSymbol[]`: `{measureIndex, offset (ticks), root, kind, bass?}`, kept sorted. Root/bass are spelled pitch classes, so they transpose with correct spelling. `chordTones()` spells the tones from interval tables (e.g. F♯m7♭5 = F♯ A C E).
- `Score.repeatStarts / repeatEnds: number[]` (measure indexes). An end-repeat jumps back once to the latest start (or bar 1).
- `NoteEvent.dynamic?: 'pp'…'ff'`: velocity pp .30 · p .42 · mp .55 · mf .68 · f .82 · ff .95, carried forward per part.
- `NoteEvent.frets?: {string, fret}[]`: one per pitch, low → high; string 1 = highest. `Part.tab?: boolean` shows a TAB staff. `Instrument.tuning/maxFret` define the fretboard.
- `writeSpanning()` splits any length into notated values (beat-aware) across barlines and ties them. `measuresFromTimed()` builds full measures from absolute-time notes (used by MIDI import and the arranger).
- `NoteEvent.slurStart / slurStop`: one slur at a time per part (no nesting). A note may end one slur and start the next.
- `Score.voltas: {start, end, number: 1|2}[]`: ending brackets over measure ranges. `playbackOrder()` plays the ending whose number matches the pass, then resets to pass 1 once the section is left.
- `diffScores(a, b)` (`domain/diff.ts`): musical comparison of two scores for the compare view.

## Phase 4: learning model (`src/learning/`)
- **Concept** `{id, area, name, summary, lesson[], drills[], requires?, selfLog?}`: 21 concepts (intervals, chords, harmony, melody, reading, voice, theory, instrument).
- **Dimension**: familiarity · theory · recognition · execution · application.
- **Evidence** `{conceptId, dimension, score 0–1, weight, at, source: exercise | lesson | practice-log | self-report, drill?, level?, item?, answer?, note?}`. Only evidence is stored; levels are derived (TD-016).
- **Drill question** `{drill, level, item, conceptId, dimension, prompt, cues[{midis, start, dur}], answer, options? | slots? | dictation? | reading? | sing?}`. `check()` returns a score (partial credit for progressions and dictation), an explanation and `compareCues` for what the user's answer sounds like.
- Musical rules the tests enforce: interval cues span exactly the named number of semitones; chord cues contain exactly the quality's pitch classes (inversions included); scale-degree questions open with a cadence whose first and last chords are tonic triads and end on the stated degree; progression bass and chord tones match the numerals; dictation stays in the key and within the level's leaps; reading notes are naturals in the level's range and the engraved MusicXML shows that note; sung pitch is scored in cents folded to the nearest octave.

## Phase 5: harmony, styles and form
- **Key** `{tonic: PitchClass, mode: major | minor}`; **Progression** `{key, chords: [{id, symbol, beats}]}`. Chords are stored as symbols; numerals are derived by `analyzeChord` (so transposing keeps them).
- **Numerals**: degrees count from the tonic's major scale (♭VII, ♭VI are the same in any key); in minor keys the plain numerals follow natural minor (III, VI, VII), with V/V7 and vii° from harmonic minor. Secondary functions are written `V7/x`. A dominant 7th on the tonic of a major key is read as the blues I7.
- **ScaleChoice** `{root, scale, notes, chordTones, tensions[{pc, label}], avoid[{pc, reason}], reason}`. Every non-pentatonic choice contains all chord tones (tested). Avoid notes are scale notes a half step above a chord tone.
- **BackingTrack** `{notes[{part, tick, dur, midis | drum, velocity, chord, role}], totalTicks, chordStarts}` at PPQ 960 in 4/4; swing and shuffle put off-beats at 2/3 of the beat. Bass notes carry their role (root, third, fifth, sixth, seventh, approach, anticipation) and tests check each one.
- **Section** `{id, name, start, note?}` on the score; a section ends where the next begins. Measure operations (insert, delete, copy, reorder) remap chords, repeats, endings and sections together.
- **Idea** `{kind, title, notes, tags, progression?, style?, bpm?, takeId?, projectId?}` and **Take** `{blob, mime, durationSec, backing?, offsetSec?, source}` in IndexedDB.
