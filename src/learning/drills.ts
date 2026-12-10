/**
 * Ear-training and reading drills: question generators, answer checking with explanations, and the
 * adaptive level logic. Pure and seedable (tests use a fixed seed); audio is described as cues
 * (MIDI notes with start times in seconds) and played by the engine.
 */
import { fromMidi, pitchName } from '../domain/pitch';
import type { Dimension } from './concepts';
import type { Evidence } from './skills';

export type DrillKind = 'interval' | 'chord' | 'degree' | 'progression' | 'dictation' | 'reading' | 'sing';

export interface Cue {
  midis: number[];
  start: number;
  dur: number;
}

export interface Option {
  id: string;
  label: string;
}

export interface Question {
  drill: DrillKind;
  level: number;
  /** Adaptivity key (e.g. "M6", "dom7", "♭3") */
  item: string;
  conceptId: string;
  dimension: Dimension;
  prompt: string;
  cues: Cue[];
  /** Correct answer, in the same encoding as the user's answer */
  answer: string;
  options?: Option[];
  /** Progression: options per slot; slot 0 is given */
  slots?: { count: number; given: string[]; options: Option[] };
  /** Dictation */
  dictation?: { keyFifths: number; tonic: number; first: number; length: number; scale: number[] };
  /** Reading */
  reading?: { clef: 'treble' | 'bass'; midi: number };
  /** Singing */
  sing?: { target: number; reference: number };
  /** How the question was voiced (to play the user's answer for comparison) */
  ref?: { root: number; dir?: 'asc' | 'desc' | 'harm'; inversion?: number };
}

export interface Result {
  score: number;
  correct: boolean;
  expectedLabel: string;
  givenLabel: string;
  explanation: string;
  /** What the user's answer would have sounded like, to compare */
  compareCues?: Cue[];
}

export interface DrillInfo {
  kind: DrillKind;
  name: string;
  description: string;
  levels: string[];
  dimension: Dimension;
}

// ---------------------------------------------------------------- RNG

export type Rng = () => number;
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T>(rng: Rng, xs: T[]) => xs[Math.floor(rng() * xs.length)];

/**
 * Weighted choice favouring items answered wrongly in the last attempts (and unseen ones a bit).
 * `history` is this drill's exercise evidence.
 */
export function pickItem(rng: Rng, pool: string[], history: Evidence[]): string {
  const weights = pool.map((item) => {
    const h = history.filter((e) => e.item === item).sort((a, b) => b.at - a.at).slice(0, 10);
    if (!h.length) return 1.5;
    const err = 1 - h.reduce((a, e) => a + e.score, 0) / h.length;
    return 1 + 3 * err;
  });
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool.at(-1)!;
}

// ---------------------------------------------------------------- Shared music helpers

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
/** Major keys used for tonal drills (up to 4 accidentals), as [fifths, tonic pitch class] */
const KEYS: [number, number][] = [[0, 0], [1, 7], [2, 2], [3, 9], [4, 4], [-1, 5], [-2, 10], [-3, 3], [-4, 8]];

function pickKey(rng: Rng, lo: number, hi: number): { fifths: number; tonic: number } {
  const [fifths, pc] = pick(rng, KEYS);
  let tonic = lo + ((pc - lo) % 12 + 12) % 12;
  if (tonic > hi) tonic -= 12;
  return { fifths, tonic };
}

const name = (midi: number, fifths = 0) => pitchName(fromMidi(midi, fifths));
/** "a major 3rd", "an octave" */
const an = (w: string) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;

/** I – IV – V7 – I in close position around the tonic. */
function cadence(tonic: number, start = 0, step = 0.65): Cue[] {
  const T = tonic;
  return [
    [T - 12, T + 4, T + 7, T + 12],
    [T - 7, T + 5, T + 9, T + 12],
    [T - 5, T + 2, T + 5, T + 11],
    [T - 12, T + 4, T + 7, T + 12],
  ].map((midis, i) => ({ midis, start: start + i * step, dur: step * (i === 3 ? 1.6 : 0.95) }));
}

// ---------------------------------------------------------------- Intervals

export const INTERVAL_DEFS: { id: string; semis: number; name: string; concept: string; hint: string }[] = [
  { id: 'm2', semis: 1, name: 'minor 2nd', concept: 'int.seconds', hint: 'the tightest step: a leading tone into the tonic' },
  { id: 'M2', semis: 2, name: 'major 2nd', concept: 'int.seconds', hint: 'a plain scale step' },
  { id: 'm3', semis: 3, name: 'minor 3rd', concept: 'int.thirds', hint: 'the bottom of a minor chord: darker' },
  { id: 'M3', semis: 4, name: 'major 3rd', concept: 'int.thirds', hint: 'the bottom of a major chord: bright (guitar G–B strings)' },
  { id: 'P4', semis: 5, name: 'perfect 4th', concept: 'int.perfect', hint: 'open and a little suspended; guitar strings E–A' },
  { id: 'TT', semis: 6, name: 'tritone', concept: 'int.tritone', hint: 'unstable, splits the octave; the 3rd–7th of a V7' },
  { id: 'P5', semis: 7, name: 'perfect 5th', concept: 'int.perfect', hint: 'hollow and stable; your violin strings G–D' },
  { id: 'm6', semis: 8, name: 'minor 6th', concept: 'int.sixths', hint: 'an inverted major 3rd: wide and plaintive' },
  { id: 'M6', semis: 9, name: 'major 6th', concept: 'int.sixths', hint: 'an inverted minor 3rd: wide and warm' },
  { id: 'm7', semis: 10, name: 'minor 7th', concept: 'int.sevenths', hint: 'a step short of the octave: bluesy' },
  { id: 'M7', semis: 11, name: 'major 7th', concept: 'int.sevenths', hint: 'a semitone short of the octave: tense' },
  { id: 'P8', semis: 12, name: 'octave', concept: 'int.perfect', hint: 'the same note, higher' },
];
const INTERVAL_LEVELS: { set: string[]; dirs: ('asc' | 'desc' | 'harm')[] }[] = [
  { set: ['M3', 'm3', 'P5', 'P8'], dirs: ['asc'] },
  { set: ['M2', 'm3', 'M3', 'P4', 'P5', 'M6', 'P8'], dirs: ['asc'] },
  { set: INTERVAL_DEFS.map((d) => d.id), dirs: ['asc', 'desc'] },
  { set: INTERVAL_DEFS.map((d) => d.id), dirs: ['asc', 'desc', 'harm'] },
];
const DIR_WORD = { asc: 'ascending', desc: 'descending', harm: 'together' } as const;

function intervalCues(root: number, semis: number, dir: 'asc' | 'desc' | 'harm'): Cue[] {
  if (dir === 'harm') return [{ midis: [root, root + semis], start: 0, dur: 1.6 }];
  const [a, b] = dir === 'asc' ? [root, root + semis] : [root + semis, root];
  return [{ midis: [a], start: 0, dur: 0.9 }, { midis: [b], start: 0.95, dur: 1.1 }];
}

function intervalQuestion(rng: Rng, level: number, history: Evidence[]): Question {
  const L = INTERVAL_LEVELS[level - 1];
  const id = pickItem(rng, L.set, history);
  const def = INTERVAL_DEFS.find((d) => d.id === id)!;
  const dir = pick(rng, L.dirs);
  const root = int(rng, 55, 84 - def.semis - 7);
  return {
    drill: 'interval', level, item: id, conceptId: def.concept, dimension: 'recognition',
    prompt: `Which interval? (${DIR_WORD[dir]})`,
    cues: intervalCues(root, def.semis, dir),
    answer: id,
    options: INTERVAL_DEFS.filter((d) => L.set.includes(d.id)).map((d) => ({ id: d.id, label: `${d.id} · ${d.name}` })),
    ref: { root, dir },
  };
}

// ---------------------------------------------------------------- Chord qualities

export const CHORD_DEFS: { id: string; semis: number[]; name: string; concept: string; hint: string }[] = [
  { id: 'maj', semis: [0, 4, 7], name: 'major', concept: 'ch.triads', hint: 'bright and settled' },
  { id: 'min', semis: [0, 3, 7], name: 'minor', concept: 'ch.triads', hint: 'darker, still stable' },
  { id: 'dim', semis: [0, 3, 6], name: 'diminished', concept: 'ch.triads', hint: 'compressed, wants to resolve' },
  { id: 'aug', semis: [0, 4, 8], name: 'augmented', concept: 'ch.triads', hint: 'floating, symmetrical, no clear root' },
  { id: 'maj7', semis: [0, 4, 7, 11], name: 'major 7th', concept: 'ch.sevenths', hint: 'glossy, the 7th a semitone under the root' },
  { id: 'dom7', semis: [0, 4, 7, 10], name: 'dominant 7th', concept: 'ch.sevenths', hint: 'has the tritone: wants to move' },
  { id: 'm7', semis: [0, 3, 7, 10], name: 'minor 7th', concept: 'ch.sevenths', hint: 'soft, minor with an open top' },
  { id: 'm7b5', semis: [0, 3, 6, 10], name: 'half-diminished (m7♭5)', concept: 'ch.sevenths', hint: 'dark and leaning, the ii of minor' },
  { id: 'dim7', semis: [0, 3, 6, 9], name: 'diminished 7th', concept: 'ch.sevenths', hint: 'all minor thirds: tense, symmetrical' },
];
const CHORD_LEVELS = [['maj', 'min'], ['maj', 'min', 'dim', 'aug'], ['maj7', 'dom7', 'm7', 'm7b5'], CHORD_DEFS.map((c) => c.id)];

function voiceChord(root: number, semis: number[], inversion: number): number[] {
  const notes = semis.map((s) => root + s);
  for (let k = 0; k < inversion; k++) notes.push(notes.shift()! + 12);
  return notes;
}

function chordCues(notes: number[], level: number): Cue[] {
  const block = { midis: notes, start: 0, dur: 1.5 };
  if (level >= 3) return [block];
  return [block, ...notes.map((m, i) => ({ midis: [m], start: 1.7 + i * 0.4, dur: 0.45 }))];
}

function chordQuestion(rng: Rng, level: number, history: Evidence[]): Question {
  const set = CHORD_LEVELS[level - 1];
  const id = pickItem(rng, set, history);
  const def = CHORD_DEFS.find((c) => c.id === id)!;
  const inversion = level >= 4 ? int(rng, 0, def.semis.length - 1) : 0;
  const root = int(rng, 50, 60);
  const notes = voiceChord(root, def.semis, inversion);
  return {
    drill: 'chord', level, item: id, conceptId: def.concept, dimension: 'recognition',
    prompt: `Which chord quality?${level >= 4 ? ' (may be inverted)' : ''}`,
    cues: chordCues(notes, level),
    answer: id,
    options: CHORD_DEFS.filter((c) => set.includes(c.id)).map((c) => ({ id: c.id, label: c.name })),
    ref: { root, inversion },
  };
}

// ---------------------------------------------------------------- Scale degrees

export const DEGREE_DEFS: { id: string; semis: number; chromatic: boolean; hint: string }[] = [
  { id: '1', semis: 0, chromatic: false, hint: 'home: complete rest' },
  { id: '♭2', semis: 1, chromatic: true, hint: 'a dark semitone above home (Phrygian)' },
  { id: '2', semis: 2, chromatic: false, hint: 'a step above home, wants to fall to 1 or rise to 3' },
  { id: '♭3', semis: 3, chromatic: true, hint: 'the minor/blue third' },
  { id: '3', semis: 4, chromatic: false, hint: 'stable and bright: the colour of the major key' },
  { id: '4', semis: 5, chromatic: false, hint: 'leans down to 3' },
  { id: '♯4', semis: 6, chromatic: true, hint: 'the Lydian colour, pulls up to 5' },
  { id: '5', semis: 7, chromatic: false, hint: 'stable but open' },
  { id: '♭6', semis: 8, chromatic: true, hint: 'borrowed from minor, sighs down to 5' },
  { id: '6', semis: 9, chromatic: false, hint: 'light and suspended, often falls to 5' },
  { id: '♭7', semis: 10, chromatic: true, hint: 'the Mixolydian/blues 7th' },
  { id: '7', semis: 11, chromatic: false, hint: 'the leading tone, pulls hard up to 1' },
];
const DEGREE_LEVELS = [['1', '3', '5'], DEGREE_DEFS.filter((d) => !d.chromatic).map((d) => d.id), DEGREE_DEFS.map((d) => d.id)];

function degreeQuestion(rng: Rng, level: number, history: Evidence[]): Question {
  const set = DEGREE_LEVELS[level - 1];
  const id = pickItem(rng, set, history);
  const def = DEGREE_DEFS.find((d) => d.id === id)!;
  const { fifths, tonic } = pickKey(rng, 57, 66);
  const target = tonic + def.semis;
  const cad = cadence(tonic);
  return {
    drill: 'degree', level, item: id, conceptId: def.chromatic ? 'h.chromatic-degrees' : 'h.scale-degrees', dimension: 'recognition',
    prompt: 'After the cadence: which scale degree is the last note?',
    cues: [...cad, { midis: [target], start: cad.at(-1)!.start + 1.6, dur: 1.4 }],
    answer: id,
    options: DEGREE_DEFS.filter((d) => set.includes(d.id)).map((d) => ({ id: d.id, label: d.id })),
    dictation: { keyFifths: fifths, tonic, first: target, length: 1, scale: MAJOR },
  };
}

// ---------------------------------------------------------------- Progressions

const NUMERALS: Record<string, { root: number; semis: number[] }> = {
  I: { root: 0, semis: [0, 4, 7] },
  ii: { root: 2, semis: [0, 3, 7] },
  iii: { root: 4, semis: [0, 3, 7] },
  IV: { root: 5, semis: [0, 4, 7] },
  V: { root: 7, semis: [0, 4, 7] },
  vi: { root: 9, semis: [0, 3, 7] },
  V7: { root: 7, semis: [0, 4, 10] }, // 5th omitted
};
const PROG_LEVELS = [['I', 'IV', 'V'], ['I', 'ii', 'IV', 'V', 'vi'], ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'V7']];

function progressionCues(tonic: number, numerals: string[], step = 1.1): Cue[] {
  return numerals.map((n, i) => {
    const { root, semis } = NUMERALS[n];
    // Upper voices: chord tones in the octave above the tonic (close position, smooth by construction)
    const upper = semis.map((s) => tonic + ((root + s) % 12)).sort((a, b) => a - b);
    const bass = tonic - 12 + root - (root > 7 ? 12 : 0);
    return { midis: [bass, ...upper], start: i * step, dur: step * 0.92 };
  });
}

function progressionQuestion(rng: Rng, level: number): Question {
  const pool = PROG_LEVELS[level - 1];
  const seq = ['I'];
  while (seq.length < 4) {
    const n = pick(rng, pool);
    if (n !== seq.at(-1) && !(n === 'V7' && seq.at(-1) === 'V')) seq.push(n);
  }
  const { fifths, tonic } = pickKey(rng, 57, 64);
  return {
    drill: 'progression', level, item: seq.join('-'), conceptId: 'h.progressions', dimension: 'recognition',
    prompt: 'Four chords in a major key; the first is I. Name chords 2–4.',
    cues: progressionCues(tonic, seq),
    answer: seq.join('-'),
    slots: { count: 4, given: ['I'], options: pool.map((n) => ({ id: n, label: n })) },
    dictation: { keyFifths: fifths, tonic, first: tonic, length: 4, scale: MAJOR },
  };
}

// ---------------------------------------------------------------- Melodic dictation

/** MIDI of scale index k (0 = tonic, 7 = octave, negative = below) */
export const scaleMidi = (tonic: number, k: number) => tonic + 12 * Math.floor(k / 7) + MAJOR[((k % 7) + 7) % 7];

const DICTATION_LEVELS = [
  { length: 3, starts: [0], maxLeap: 1, lo: 0, hi: 7 },
  { length: 4, starts: [0, 2, 4], maxLeap: 2, lo: 0, hi: 7 },
  { length: 5, starts: [0, 2, 4, 7], maxLeap: 4, lo: -3, hi: 9 },
];

function dictationQuestion(rng: Rng, level: number): Question {
  const L = DICTATION_LEVELS[level - 1];
  const { fifths, tonic } = pickKey(rng, 60, 67);
  const ks = [pick(rng, L.starts)];
  while (ks.length < L.length) {
    const prev = ks.at(-1)!;
    let k: number;
    do k = prev + (rng() < 0.5 ? -1 : 1) * int(rng, 1, L.maxLeap);
    while (k < L.lo || k > L.hi);
    ks.push(k);
  }
  const midis = ks.map((k) => scaleMidi(tonic, k));
  const tonicChord: Cue = { midis: [tonic - 12, tonic, tonic + 4, tonic + 7], start: 0, dur: 1.1 };
  return {
    drill: 'dictation', level, item: `len${L.length}`, conceptId: 'mel.dictation', dimension: 'recognition',
    prompt: `Tonic chord, then a ${L.length}-note melody. The first note is given; enter the rest.`,
    cues: [tonicChord, ...midis.map((m, i) => ({ midis: [m], start: 1.5 + i * 0.65, dur: 0.6 }))],
    answer: midis.join(','),
    dictation: { keyFifths: fifths, tonic, first: midis[0], length: L.length, scale: MAJOR },
  };
}

// ---------------------------------------------------------------- Note reading

const READ_RANGES: Record<'treble' | 'bass', [number, number][]> = {
  // [lowest, highest] MIDI per level (naturals only)
  treble: [[64, 77], [57, 84], [53, 88]], // E4–F5 (on the staff), A3–C6 (±2 ledger lines), F3–E6 (±3)
  bass: [[43, 57], [36, 64], [33, 67]], // G2–A3, C2–E4, A1–G4
};
const NATURAL = new Set([0, 2, 4, 5, 7, 9, 11]);

function readingQuestion(rng: Rng, level: number, clefs: 'treble' | 'bass' | 'both'): Question {
  const clef = clefs === 'both' ? (rng() < 0.5 ? 'treble' : 'bass') : clefs;
  const [lo, hi] = READ_RANGES[clef][level - 1];
  let midi: number;
  do midi = int(rng, lo, hi);
  while (!NATURAL.has(midi % 12));
  const letter = name(midi)[0];
  return {
    drill: 'reading', level, item: `${clef}:${name(midi)}`, conceptId: clef === 'treble' ? 'read.treble' : 'read.bass', dimension: 'execution',
    prompt: 'Name the note (A–G keys).',
    cues: [{ midis: [midi], start: 0, dur: 1 }],
    answer: letter,
    options: ['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((l) => ({ id: l, label: l })),
    reading: { clef, midi },
  };
}

/** Minimal MusicXML for one whole note in a plain clef (no time signature shown). */
export function readingMusicXML(clef: 'treble' | 'bass', midi: number): string {
  const p = fromMidi(midi, 0);
  const c = clef === 'treble' ? '<sign>G</sign><line>2</line>' : '<sign>F</sign><line>4</line>';
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name print-object="no"></part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time print-object="no"><beats>4</beats><beat-type>4</beat-type></time><clef>${c}</clef></attributes><note><pitch><step>${p.step}</step><octave>${p.octave}</octave></pitch><duration>4</duration><type>whole</type></note><barline location="right"><bar-style>none</bar-style></barline></measure></part></score-partwise>`;
}

// ---------------------------------------------------------------- Singing

const SING_LEVELS = [['P1'], ['M3', 'P4', 'P5', 'P8'], ['m3', 'M3', 'P4', 'P5', 'M6', 'm7', 'P8']];
export const VOICE_RANGES = { low: [43, 60], mid: [48, 67], high: [55, 74] } as const;
export type VoiceRange = keyof typeof VOICE_RANGES;

function singQuestion(rng: Rng, level: number, history: Evidence[], range: VoiceRange): Question {
  const id = pickItem(rng, SING_LEVELS[level - 1], history);
  const semis = id === 'P1' ? 0 : INTERVAL_DEFS.find((d) => d.id === id)!.semis;
  const [lo, hi] = VOICE_RANGES[range];
  const reference = int(rng, lo, hi - semis);
  const target = reference + semis;
  return {
    drill: 'sing', level, item: id, conceptId: 'voice.pitch', dimension: 'execution',
    prompt: id === 'P1' ? 'Sing the note you hear, and hold it.' : `Sing a ${INTERVAL_DEFS.find((d) => d.id === id)!.name} above the note you hear, and hold it.`,
    cues: [{ midis: [reference], start: 0, dur: 1.5 }],
    answer: String(target),
    sing: { target, reference },
  };
}

/** Cents from the target, folded to the nearest octave (voices differ; octave errors are not penalised). */
export function centsOff(detectedMidi: number, target: number): number {
  let d = detectedMidi - target;
  d -= 12 * Math.round(d / 12);
  return Math.round(d * 100);
}

// ---------------------------------------------------------------- Registry

export const DRILLS: DrillInfo[] = [
  { kind: 'interval', name: 'Intervals', dimension: 'recognition', description: 'Melodic and harmonic intervals up to the octave.', levels: ['3rds, 5th, octave · ascending', '+ 2nd, 4th, 6th · ascending', 'All · ascending and descending', 'All · also played together'] },
  { kind: 'chord', name: 'Chord qualities', dimension: 'recognition', description: 'Triads and seventh chords by their sound.', levels: ['Major / minor', 'All triads', 'Seventh chords', 'All, with inversions'] },
  { kind: 'degree', name: 'Scale degrees', dimension: 'recognition', description: 'A cadence sets the key; name the degree of the next note.', levels: ['1, 3, 5', 'All diatonic degrees', 'Diatonic and chromatic'] },
  { kind: 'progression', name: 'Progressions', dimension: 'recognition', description: 'Four-chord progressions in major keys.', levels: ['I, IV, V', '+ ii, vi', '+ iii, V7'] },
  { kind: 'dictation', name: 'Melodic dictation', dimension: 'recognition', description: 'Short melodies after a tonic chord. Answer with 1–8 (scale degrees) or the keyboard.', levels: ['3 notes, steps', '4 notes, steps and 3rds', '5 notes, leaps, wider range'] },
  { kind: 'reading', name: 'Note reading', dimension: 'execution', description: 'Name notes in treble or bass clef. Answer with the A–G keys.', levels: ['On the staff', 'Up to 2 ledger lines', 'Up to 3 ledger lines'] },
  { kind: 'sing', name: 'Pitch matching (mic)', dimension: 'execution', description: 'Sing the note, or an interval above it. Pitch is analysed in this tab; nothing is recorded or sent.', levels: ['Unison', '3rd, 4th, 5th, octave', 'Wider choice of intervals'] },
];
export const drillInfo = (k: DrillKind) => DRILLS.find((d) => d.kind === k)!;

export interface DrillSettings {
  clefs: 'treble' | 'bass' | 'both';
  voiceRange: VoiceRange;
}
export const DEFAULT_SETTINGS: DrillSettings = { clefs: 'both', voiceRange: 'mid' };

export function generate(kind: DrillKind, level: number, rng: Rng, history: Evidence[] = [], settings: DrillSettings = DEFAULT_SETTINGS): Question {
  const L = Math.max(1, Math.min(level, drillInfo(kind).levels.length));
  switch (kind) {
    case 'interval': return intervalQuestion(rng, L, history);
    case 'chord': return chordQuestion(rng, L, history);
    case 'degree': return degreeQuestion(rng, L, history);
    case 'progression': return progressionQuestion(rng, L);
    case 'dictation': return dictationQuestion(rng, L);
    case 'reading': return readingQuestion(rng, L, settings.clefs);
    case 'sing': return singQuestion(rng, L, history, settings.voiceRange);
  }
}

// ---------------------------------------------------------------- Checking

export function check(q: Question, given: string): Result {
  switch (q.drill) {
    case 'interval': {
      const e = INTERVAL_DEFS.find((d) => d.id === q.answer)!;
      const g = INTERVAL_DEFS.find((d) => d.id === given);
      const ok = given === q.answer;
      return {
        score: ok ? 1 : 0, correct: ok, expectedLabel: `${e.id} · ${e.name}`, givenLabel: g ? `${g.id} · ${g.name}` : given,
        explanation: ok
          ? `${e.name} (${e.semis} semitones): ${e.hint}.`
          : `It was ${an(e.name)} (${e.semis} semitones), not ${an(g?.name ?? given)} (${g?.semis} semitones). Listen for ${e.hint}.`,
        compareCues: g ? intervalCues(q.ref!.root, g.semis, q.ref!.dir ?? 'asc') : undefined,
      };
    }
    case 'chord': {
      const e = CHORD_DEFS.find((d) => d.id === q.answer)!;
      const g = CHORD_DEFS.find((d) => d.id === given);
      const ok = given === q.answer;
      return {
        score: ok ? 1 : 0, correct: ok, expectedLabel: e.name, givenLabel: g?.name ?? given,
        explanation: ok ? `${e.name}: ${e.hint}.` : `It was ${e.name} (${e.hint}), not ${g?.name}. ${g ? `${g.name[0].toUpperCase()}${g.name.slice(1)} would be ${g.hint}.` : ''}`,
        compareCues: g ? chordCues(voiceChord(q.ref!.root, g.semis, Math.min(q.ref!.inversion ?? 0, g.semis.length - 1)), q.level) : undefined,
      };
    }
    case 'degree': {
      const e = DEGREE_DEFS.find((d) => d.id === q.answer)!;
      const g = DEGREE_DEFS.find((d) => d.id === given);
      const ok = given === q.answer;
      const T = q.dictation!.tonic;
      const k = q.dictation!.keyFifths;
      return {
        score: ok ? 1 : 0, correct: ok, expectedLabel: `${e.id} (${name(T + e.semis, k)} in ${name(T, k).replace(/\d/, '')} major)`, givenLabel: g?.id ?? given,
        explanation: ok ? `Degree ${e.id}: ${e.hint}.` : `It was ${e.id}: ${e.hint}. You answered ${g?.id}: ${g?.hint}.`,
        compareCues: g ? [...cadence(T), { midis: [T + g.semis], start: 3.55, dur: 1.4 }] : undefined,
      };
    }
    case 'progression': {
      const exp = q.answer.split('-');
      const got = given.split('-');
      const right = exp.slice(1).filter((n, i) => got[i + 1] === n).length;
      const score = right / (exp.length - 1);
      return {
        score, correct: score === 1, expectedLabel: exp.join(' – '), givenLabel: got.join(' – '),
        explanation: score === 1 ? `${exp.join(' – ')}. Follow the bass first, then check major/minor.`
          : `${right} of ${exp.length - 1} right. It was ${exp.join(' – ')}. Mixing up ${exp.map((n, i) => (got[i] && got[i] !== n ? `${n}/${got[i]}` : '')).filter(Boolean).join(', ')} is common: listen to the bass movement first.`,
        compareCues: progressionCues(q.dictation!.tonic, got.map((n) => (NUMERALS[n] ? n : 'I'))),
      };
    }
    case 'dictation': {
      const exp = q.answer.split(',').map(Number);
      const got = given.split(',').filter(Boolean).map(Number);
      const k = q.dictation!.keyFifths;
      const right = exp.slice(1).filter((m, i) => got[i + 1] === m).length;
      const score = right / (exp.length - 1);
      return {
        score, correct: score === 1, expectedLabel: exp.map((m) => name(m, k)).join(' '), givenLabel: got.map((m) => name(m, k)).join(' '),
        explanation: score === 1 ? 'Exactly right.' : `${right} of ${exp.length - 1} notes right. Check the contour first (up or down, step or leap), then the landing notes.`,
        compareCues: got.map((m, i) => ({ midis: [m], start: i * 0.65, dur: 0.6 })),
      };
    }
    case 'reading': {
      const ok = given.toUpperCase() === q.answer;
      const n = name(q.reading!.midi);
      return {
        score: ok ? 1 : 0, correct: ok, expectedLabel: n, givenLabel: given.toUpperCase(),
        explanation: ok ? `${n}.` : `It's ${n}. ${q.reading!.clef === 'bass' ? 'In the bass clef, anchor on F3 (between the dots, 4th line) or middle C (one ledger line above).' : 'Anchor on G4 (2nd line) or middle C (one ledger line below).'}`,
      };
    }
    case 'sing': {
      const detected = Number(given);
      const target = q.sing!.target;
      if (!Number.isFinite(detected)) return { score: 0, correct: false, expectedLabel: name(target), givenLabel: '—', explanation: 'No stable pitch was detected.' };
      const c = centsOff(detected, target);
      const score = Math.abs(c) <= 25 ? 1 : Math.abs(c) <= 50 ? 0.5 : 0;
      const off = Math.abs(c) < 100 ? `${Math.abs(c)} cents ${c > 0 ? 'sharp' : 'flat'}` : `${Math.abs(c / 100).toFixed(1)} semitones ${c > 0 ? 'high' : 'low'}`;
      return {
        score, correct: score === 1, expectedLabel: name(target), givenLabel: name(Math.round(detected)),
        explanation: score === 1 ? `In tune (${off}).` : score === 0.5 ? `Close: ${off}.` : `${off}. Try humming it first, then sing on "ah".`,
        compareCues: [{ midis: [q.sing!.reference], start: 0, dur: 1 }, { midis: [target], start: 1.1, dur: 1.4 }],
      };
    }
  }
}

// ---------------------------------------------------------------- Adaptive level

export interface DrillProgress {
  kind: DrillKind;
  level: number;
  /** Scores at the current level, oldest first (at most 12 kept) */
  recent: number[];
}

/**
 * Up a level after 10+ answers at this level averaging ≥ 85%; down after 8+ averaging < 50%.
 * Moving resets the window, so one lucky streak can't skip several levels.
 */
export function updateProgress(p: DrillProgress, score: number): { progress: DrillProgress; change?: 'up' | 'down' } {
  const recent = [...p.recent, score].slice(-12);
  const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
  const max = drillInfo(p.kind).levels.length;
  if (recent.length >= 10 && avg >= 0.85 && p.level < max) return { progress: { ...p, level: p.level + 1, recent: [] }, change: 'up' };
  if (recent.length >= 8 && avg < 0.5 && p.level > 1) return { progress: { ...p, level: p.level - 1, recent: [] }, change: 'down' };
  return { progress: { ...p, recent } };
}
