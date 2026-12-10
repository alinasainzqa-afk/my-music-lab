/**
 * Concept catalogue for the Academy. Each concept is tracked on five dimensions (skills.ts).
 * `drills` names the exercise kinds that produce evidence for it; concepts without a drill can
 * only gain evidence from lessons (familiarity) or self-reported practice (execution/application).
 * Lessons are short on purpose: written for a returning musician, not a beginner.
 */
import type { DrillKind } from './drills';

export type Dimension = 'familiarity' | 'theory' | 'recognition' | 'execution' | 'application';
export const DIMENSIONS: Dimension[] = ['familiarity', 'theory', 'recognition', 'execution', 'application'];
export const DIMENSION_LABEL: Record<Dimension, string> = {
  familiarity: 'Familiarity',
  theory: 'Theory',
  recognition: 'Recognition',
  execution: 'Execution',
  application: 'Application',
};

export type Area = 'Intervals' | 'Chords' | 'Harmony' | 'Melody' | 'Reading' | 'Voice' | 'Instruments' | 'Theory';
export const AREAS: Area[] = ['Intervals', 'Chords', 'Harmony', 'Melody', 'Reading', 'Voice', 'Theory', 'Instruments'];

export interface Concept {
  id: string;
  area: Area;
  name: string;
  summary: string;
  /** Paragraphs */
  lesson: string[];
  drills: DrillKind[];
  /** Concepts that should be solid before this one is recommended as "next" */
  requires?: string[];
  /** Dimensions a practice log can speak to (things the app cannot check itself) */
  selfLog?: Dimension[];
}

export const CONCEPTS: Concept[] = [
  {
    id: 'int.seconds', area: 'Intervals', name: 'Seconds (m2, M2)', drills: ['interval'],
    summary: 'Half and whole steps: the raw material of every melody.',
    lesson: [
      'A minor second is one semitone (E–F, B–C), a major second two (C–D). Melodies move mostly by seconds, so recognising them is less about the interval in isolation and more about hearing which step of the scale you are on.',
      'Listen for tension: the minor second rubs hard when played together (harmonic) and leans strongly when played in sequence, the way a leading tone pulls to the tonic.',
    ],
  },
  {
    id: 'int.thirds', area: 'Intervals', name: 'Thirds (m3, M3)', drills: ['interval'],
    summary: 'The interval that decides major or minor.',
    lesson: [
      'A minor third spans three semitones, a major third four. Stacked thirds build every chord in tonal music, and the lower third of a triad is what makes it major or minor.',
      'On guitar the G and B strings are a major third apart (every other adjacent pair is a fourth). Harmonically, the major third sounds bright and settled, the minor third darker. Melodically, the minor third is the "calling" interval of many folk tunes.',
    ],
  },
  {
    id: 'int.perfect', area: 'Intervals', name: 'Perfect intervals (P4, P5, P8)', drills: ['interval'],
    summary: 'The open, hollow intervals that tune instruments.',
    lesson: [
      'Fourth (5 semitones), fifth (7) and octave (12) are called perfect because they stay consonant in their basic form and turn diminished or augmented when altered, never major or minor.',
      'Your violin is tuned in fifths (G–D–A–E), so the fifth is likely the interval you have heard most. The fourth is the same pair of notes inverted: guitar strings E–A–D–G are tuned in fourths. If you are unsure between the two, ask whether the top note sounds like home (fourth upward, as in a V–I bass) or the bottom note does (fifth).',
    ],
  },
  {
    id: 'int.tritone', area: 'Intervals', name: 'Tritone', drills: ['interval'], requires: ['int.perfect'],
    summary: 'Six semitones: the unstable heart of the dominant seventh.',
    lesson: [
      'The tritone (augmented fourth or diminished fifth, six semitones) splits the octave exactly in half. Inverted, it is still a tritone.',
      'It sits between the 3rd and the 7th of every dominant seventh chord (B–F in G7), and its resolution inward (B→C, F→E) is the engine of the V7–I cadence. Hear it as a fifth that is "one semitone short" or a fourth that is "one too wide".',
    ],
  },
  {
    id: 'int.sixths', area: 'Intervals', name: 'Sixths (m6, M6)', drills: ['interval'], requires: ['int.thirds'],
    summary: 'Inverted thirds: warm and wide.',
    lesson: [
      'A minor sixth is eight semitones, a major sixth nine. They are the inversions of the major and minor third respectively (C–E is a major third; E–C above is a minor sixth).',
      'Sixths are the classic interval of double stops and second-violin harmony lines. Tip: if you can hear the third that the sixth inverts, flip it mentally; major sixth ↔ minor third.',
    ],
  },
  {
    id: 'int.sevenths', area: 'Intervals', name: 'Sevenths (m7, M7)', drills: ['interval'], requires: ['int.sixths'],
    summary: 'Almost an octave: the colour of seventh chords.',
    lesson: [
      'A minor seventh is ten semitones, a major seventh eleven: one tone and one semitone short of the octave.',
      'The minor seventh is the 7th of dominant and minor seventh chords and sounds open and bluesy. The major seventh is one semitone below the octave and sounds tense but sweet, the colour of maj7 chords. Comparing against the octave helps: "nearly there" (M7) versus "a step short" (m7).',
    ],
  },
  {
    id: 'ch.triads', area: 'Chords', name: 'Triad qualities', drills: ['chord'],
    summary: 'Major, minor, diminished, augmented.',
    lesson: [
      'A triad is two stacked thirds. Major = M3 + m3, minor = m3 + M3, diminished = m3 + m3, augmented = M3 + M3. The fifth is perfect in major and minor, diminished in the diminished triad and augmented in the augmented one.',
      'Diminished sounds compressed and wants to resolve, the vii° of major keys. Augmented sounds unresolved and symmetrical: every inversion has the same shape, so it has no clear root by ear.',
    ],
  },
  {
    id: 'ch.sevenths', area: 'Chords', name: 'Seventh chords', drills: ['chord'], requires: ['ch.triads', 'int.sevenths'],
    summary: 'maj7, 7, m7, m7♭5, dim7: the vocabulary of jazz and much pop.',
    lesson: [
      'Add a third on top of a triad: major triad + M7 = maj7 (C E G B); major triad + m7 = dominant 7 (C E G B♭); minor triad + m7 = m7 (C E♭ G B♭); diminished triad + m7 = half-diminished m7♭5 (C E♭ G♭ B♭); diminished triad + dim7 = fully diminished dim7 (C E♭ G♭ B𝄫).',
      'By ear: the dominant 7 has the tritone and wants to move; maj7 is still and glossy; m7 is soft; m7♭5 is dark and leaning (the ii of a minor ii–V); dim7 is symmetrical and tense, the "silent film" chord.',
    ],
  },
  {
    id: 'h.scale-degrees', area: 'Harmony', name: 'Scale degrees (tonal centre)', drills: ['degree'],
    summary: 'Hearing each note by its function in the key.',
    lesson: [
      'Relative ear training works best through function: after hearing a cadence, every note of the key has a recognisable role. 1 is rest, 5 is stable but open, 3 colours the key, 7 pulls up to 1, 4 leans down to 3, 2 and 6 want to step to their neighbours.',
      'This is the skill that lets you play by ear, transpose on the fly and learn melodies quickly. It transfers better than interval recognition, because in music you rarely hear intervals in isolation.',
    ],
  },
  {
    id: 'h.chromatic-degrees', area: 'Harmony', name: 'Chromatic degrees', drills: ['degree'], requires: ['h.scale-degrees'],
    summary: '♭3, ♯4, ♭6, ♭7, ♭2: borrowed and blue notes.',
    lesson: [
      'Notes outside the major scale have characteristic effects. ♭3 and ♭7 are the blue notes of blues and rock. ♭6 and ♭3 borrowed from the parallel minor darken a major key, as in the iv chord in a major tune. ♯4 is the Lydian colour and the leading tone of the dominant. ♭2 is the Phrygian and flamenco colour.',
      'Hear each as a distortion of a diatonic neighbour: ♭3 is a lowered 3, ♯4 an anxious step up from 4.',
    ],
  },
  {
    id: 'h.progressions', area: 'Harmony', name: 'Diatonic progressions', drills: ['progression'], requires: ['h.scale-degrees'],
    summary: 'Hearing I, ii, iii, IV, V, vi in context.',
    lesson: [
      'Follow the bass first: most progressions are recognisable from the root movement. Then confirm the quality: major chords on I, IV and V, minor on ii, iii and vi.',
      'Functional groups help when you hesitate. Tonic (I, vi, iii) is at rest, subdominant (IV, ii) moves away, dominant (V, V7) needs to return. I–V–vi–IV, ii–V–I and I–vi–IV–V account for an enormous share of popular music.',
    ],
  },
  {
    id: 'h.cadences', area: 'Harmony', name: 'Cadences', drills: [], requires: ['h.progressions'], selfLog: ['application'],
    summary: 'Authentic, plagal, half and deceptive endings.',
    lesson: [
      'Authentic: V(7)–I, the full stop. Plagal: IV–I, the "amen". Half: ends on V, a comma or question. Deceptive: V–vi, the expected resolution swerves.',
      'In orchestral parts you met these from inside the texture. Now listen for where a phrase lands; that tells you the cadence even before you name the chords.',
    ],
  },
  {
    id: 'mel.dictation', area: 'Melody', name: 'Melodic dictation', drills: ['dictation'], requires: ['h.scale-degrees'],
    summary: 'Writing down short melodies by ear.',
    lesson: [
      'Dictation combines scale-degree hearing with short-term memory. Sing the phrase back first (silently is fine), find the tonic, then work out the contour (up, down, step or leap) before naming notes.',
      'Start from strong notes: the first and last notes and the highest and lowest are easiest to fix. Fill in the steps between them afterwards.',
    ],
  },
  {
    id: 'read.treble', area: 'Reading', name: 'Treble clef reading', drills: ['reading'], selfLog: ['execution'],
    summary: 'Instant note names in the G clef, including ledger lines.',
    lesson: [
      'You have read the G clef for years, so this is about speed and ledger lines. Anchor points: G4 on the second line, the C one ledger line below the staff (middle C), A5 one ledger line above.',
      'For violin, the high ledger lines (E6 and above) are where reading tends to slow down after a break.',
    ],
  },
  {
    id: 'read.bass', area: 'Reading', name: 'Bass clef reading', drills: ['reading'], selfLog: ['execution'],
    summary: 'The F clef, for bass parts and piano left hand.',
    lesson: [
      'The F clef marks F3 on the fourth line, between its two dots. Lines from the bottom are G B D F A; spaces are A C E G.',
      'Shortcut from treble: at the same position on the staff, the bass-clef name is two letters higher than the treble-clef name (bottom line: E in treble, G in bass; top line: F in treble, A in bass). Middle C sits one ledger line above the bass staff. Electric bass and guitar parts sound an octave lower than written, which is why their clefs carry a small 8.',
    ],
  },
  {
    id: 'voice.pitch', area: 'Voice', name: 'Pitch matching (singing)', drills: ['sing'],
    summary: 'Singing a note you hear, or a given interval above it.',
    lesson: [
      'Singing is the fastest way to internalise pitch: if you can sing an interval, you can recognise it. The exercise only checks how close you are, in cents (1/100 of a semitone), so ±25 cents counts as in tune and ±50 as close.',
      'Pitch is analysed live in this tab. Nothing is recorded, stored or sent anywhere.',
    ],
  },
  {
    id: 'th.keys', area: 'Theory', name: 'Key signatures and the circle of fifths', drills: [],
    summary: 'Which sharps and flats belong to which key.',
    lesson: [
      'Sharps enter in fifths (F C G D A E B), flats in reverse (B E A D G C F). Major key with sharps: one semitone above the last sharp. Major key with flats: the second-to-last flat. The relative minor sits a minor third below.',
      'Moving one step on the circle of fifths changes one accidental. That is why closely related keys (one step apart) modulate so smoothly.',
    ],
  },
  {
    id: 'th.modes', area: 'Theory', name: 'Modes of the major scale', drills: [], requires: ['th.keys'], selfLog: ['application'],
    summary: 'Ionian to Locrian, and the one note that defines each.',
    lesson: [
      'Each mode is the major scale started on another degree. More usefully, each is a major or minor scale with one characteristic note: Lydian = major with ♯4, Mixolydian = major with ♭7, Dorian = minor with ♮6, Phrygian = minor with ♭2, Aeolian = natural minor, Locrian = minor with ♭2 and ♭5.',
      'That characteristic note is what to emphasise when improvising. The Improvisation module (Phase 5) will build exercises on it.',
    ],
  },
  {
    id: 'inst.violin', area: 'Instruments', name: 'Violin', drills: [], selfLog: ['execution', 'application'],
    summary: 'Technique and ensemble playing (self-reported).',
    lesson: [
      'The app cannot hear your bowing or check your intonation on the instrument yet. Log your practice here to keep the picture honest. After a break, intonation in higher positions and bow control at slow tempos usually return last; scales in thirds and slow long tones are efficient for both.',
    ],
  },
  {
    id: 'inst.guitar', area: 'Instruments', name: 'Guitar', drills: [], selfLog: ['execution', 'application'],
    summary: 'Chords and comping (self-reported).',
    lesson: [
      'Log practice here. The arranger in the score editor writes comping voicings on the top four strings with TAB, which makes good material for getting the left hand back: they move by small steps (voice leading).',
    ],
  },
  {
    id: 'inst.bass', area: 'Instruments', name: 'Electric bass', drills: [], selfLog: ['execution', 'application'], requires: ['read.bass'],
    summary: 'Bass lines (self-reported).',
    lesson: [
      'The bass is tuned like the lowest four strings of a guitar, an octave down (E1 A1 D2 G2). The arranger can write bass lines from chord symbols in four styles. Reading the bass clef is the main new skill.',
    ],
  },
];

export const conceptById = (id: string) => CONCEPTS.find((c) => c.id === id);
