/**
 * Tonal harmony for improvisation and composition: keys, spelled scales and modes, Roman numerals,
 * chord–scale choices with explanations, and next-chord suggestions with their reasons.
 * Everything is spelled (C♯ ≠ D♭): scales and chords are built from intervals, not semitones.
 */
import { ChordKind, ChordSymbol, PitchClass, chordName, chordTones, parseChord, pcName, pcSemitone } from './chords';
import { Step } from './pitch';
import { Interval, transposePitch } from './transpose';

export type KeyMode = 'major' | 'minor';
export interface Key {
  tonic: PitchClass;
  mode: KeyMode;
}

export const keyLabel = (k: Key) => `${pcName(k.tonic)} ${k.mode}`;

const I = (steps: number, semitones: number): Interval => ({ steps, semitones });
const iv = {
  P1: I(0, 0), m2: I(1, 1), M2: I(1, 2), A2: I(1, 3), m3: I(2, 3), M3: I(2, 4), P4: I(3, 5), A4: I(3, 6),
  d5: I(4, 6), P5: I(4, 7), m6: I(5, 8), M6: I(5, 9), d7: I(6, 9), m7: I(6, 10), M7: I(6, 11),
};

export type ScaleId =
  | 'ionian' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'aeolian' | 'locrian'
  | 'harmonic-minor' | 'phrygian-dominant' | 'melodic-minor' | 'lydian-dominant' | 'altered'
  | 'major-pentatonic' | 'minor-pentatonic' | 'blues' | 'whole-half-diminished' | 'half-whole-diminished';

export interface ScaleDef {
  id: ScaleId;
  name: string;
  /** Intervals above the root, ascending */
  intervals: Interval[];
  /** Degree labels relative to a major scale ("1", "♭3", "♯4"...) */
  degrees: string[];
  character: string;
}

const deg = (...d: string[]) => d;
export const SCALES: Record<ScaleId, ScaleDef> = {
  ionian: { id: 'ionian', name: 'Ionian (major)', intervals: [iv.P1, iv.M2, iv.M3, iv.P4, iv.P5, iv.M6, iv.M7], degrees: deg('1', '2', '3', '4', '5', '6', '7'), character: 'bright, settled' },
  dorian: { id: 'dorian', name: 'Dorian', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '2', '♭3', '4', '5', '6', '♭7'), character: 'minor with a lifted 6th: cool, open' },
  phrygian: { id: 'phrygian', name: 'Phrygian', intervals: [iv.P1, iv.m2, iv.m3, iv.P4, iv.P5, iv.m6, iv.m7], degrees: deg('1', '♭2', '♭3', '4', '5', '♭6', '♭7'), character: 'dark, Spanish-tinged ♭2' },
  lydian: { id: 'lydian', name: 'Lydian', intervals: [iv.P1, iv.M2, iv.M3, iv.A4, iv.P5, iv.M6, iv.M7], degrees: deg('1', '2', '3', '♯4', '5', '6', '7'), character: 'major with a floating ♯4' },
  mixolydian: { id: 'mixolydian', name: 'Mixolydian', intervals: [iv.P1, iv.M2, iv.M3, iv.P4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '2', '3', '4', '5', '6', '♭7'), character: 'major with a ♭7: bluesy, rock' },
  aeolian: { id: 'aeolian', name: 'Aeolian (natural minor)', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.m6, iv.m7], degrees: deg('1', '2', '♭3', '4', '5', '♭6', '♭7'), character: 'plain minor, a little sad' },
  locrian: { id: 'locrian', name: 'Locrian', intervals: [iv.P1, iv.m2, iv.m3, iv.P4, iv.d5, iv.m6, iv.m7], degrees: deg('1', '♭2', '♭3', '4', '♭5', '♭6', '♭7'), character: 'unstable, built on a diminished 5th' },
  'harmonic-minor': { id: 'harmonic-minor', name: 'Harmonic minor', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.m6, iv.M7], degrees: deg('1', '2', '♭3', '4', '5', '♭6', '7'), character: 'minor with a leading tone; the ♭6–7 step is exotic' },
  'phrygian-dominant': { id: 'phrygian-dominant', name: 'Phrygian dominant (5th mode of harmonic minor)', intervals: [iv.P1, iv.m2, iv.M3, iv.P4, iv.P5, iv.m6, iv.m7], degrees: deg('1', '♭2', '3', '4', '5', '♭6', '♭7'), character: 'a dominant that leans hard into a minor chord' },
  'melodic-minor': { id: 'melodic-minor', name: 'Melodic minor (jazz)', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.M6, iv.M7], degrees: deg('1', '2', '♭3', '4', '5', '6', '7'), character: 'minor with a major top half' },
  'lydian-dominant': { id: 'lydian-dominant', name: 'Lydian dominant', intervals: [iv.P1, iv.M2, iv.M3, iv.A4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '2', '3', '♯4', '5', '6', '♭7'), character: 'a dominant that does not resolve down a fifth' },
  altered: { id: 'altered', name: 'Altered (7th mode of melodic minor)', intervals: [iv.P1, iv.m2, I(1, 3), iv.M3, iv.d5, iv.m6, iv.m7], degrees: deg('1', '♭9', '♯9', '3', '♭5', '♭13', '♭7'), character: 'maximum tension before the resolution' },
  'major-pentatonic': { id: 'major-pentatonic', name: 'Major pentatonic', intervals: [iv.P1, iv.M2, iv.M3, iv.P5, iv.M6], degrees: deg('1', '2', '3', '5', '6'), character: 'no half steps: safe, open, country/folk' },
  'minor-pentatonic': { id: 'minor-pentatonic', name: 'Minor pentatonic', intervals: [iv.P1, iv.m3, iv.P4, iv.P5, iv.m7], degrees: deg('1', '♭3', '4', '5', '♭7'), character: 'the rock and blues workhorse' },
  blues: { id: 'blues', name: 'Blues scale', intervals: [iv.P1, iv.m3, iv.P4, iv.d5, iv.P5, iv.m7], degrees: deg('1', '♭3', '4', '♭5', '5', '♭7'), character: 'minor pentatonic plus the blue note' },
  'whole-half-diminished': { id: 'whole-half-diminished', name: 'Diminished (whole–half)', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.d5, iv.m6, iv.d7, iv.M7], degrees: deg('1', '2', '♭3', '4', '♭5', '♭6', '𝄫7', '7'), character: 'symmetrical; fits a diminished seventh chord' },
  'half-whole-diminished': { id: 'half-whole-diminished', name: 'Dominant diminished (half–whole)', intervals: [iv.P1, iv.m2, I(1, 3), iv.M3, iv.A4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '♭9', '♯9', '3', '♯11', '5', '13', '♭7'), character: 'a dominant with ♭9, ♯9, ♯11 and 13' },
};

/** Spelled scale (pitch classes) on a root. */
export function scaleNotes(root: PitchClass, id: ScaleId): PitchClass[] {
  return SCALES[id].intervals.map((i) => {
    const p = transposePitch({ ...root, octave: 4 }, i);
    return { step: p.step, alter: p.alter };
  });
}

export const samePc = (a: PitchClass, b: PitchClass) => a.step === b.step && a.alter === b.alter;
export const enharmonic = (a: PitchClass, b: PitchClass) => pcSemitone(a) === pcSemitone(b);

// ---------------- Roman numerals ----------------

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** Key scale used to spell numerals: natural minor for minor keys (V and vii° are raised by the numeral itself). */
export const keyScale = (k: Key) => scaleNotes(k.tonic, k.mode === 'major' ? 'ionian' : 'aeolian');

interface ParsedNumeral {
  /** -1 = ♭, +1 = ♯ relative to the MAJOR scale degree */
  accidental: number;
  degree: number; // 0..6
  upper: boolean;
  suffix: string; // '', '7', 'maj7', '°', '°7', 'ø7', '+', 'sus4', '6' ...
  of?: ParsedNumeral; // secondary: V7/V
}

function parseNumeralText(t: string): ParsedNumeral | null {
  const [main, of] = t.split('/');
  const m = /^(♭|b|♯|#)?(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/.exec(main.trim());
  if (!m) return null;
  const rn = m[2];
  const out: ParsedNumeral = {
    accidental: m[1] ? (m[1] === '♭' || m[1] === 'b' ? -1 : 1) : 0,
    degree: ROMAN.indexOf(rn.toUpperCase()),
    upper: rn === rn.toUpperCase(),
    suffix: m[3].replace('o', '°').replace('ø', 'ø'),
  };
  if (of) {
    const o = parseNumeralText(of);
    if (!o) return null;
    out.of = o;
  }
  return out;
}

const SUFFIX_KIND: Record<string, (upper: boolean) => ChordKind | null> = {
  '': (u) => (u ? '' : 'm'),
  '7': (u) => (u ? '7' : 'm7'),
  maj7: (u) => (u ? 'maj7' : 'mMaj7'),
  M7: (u) => (u ? 'maj7' : 'mMaj7'),
  '6': (u) => (u ? '6' : 'm6'),
  '9': (u) => (u ? '9' : 'm9'),
  maj9: () => 'maj9',
  add9: (u) => (u ? 'add9' : null),
  '°': () => 'dim',
  '°7': () => 'dim7',
  'ø7': () => 'm7b5',
  ø: () => 'm7b5',
  '+': () => 'aug',
  sus4: () => 'sus4',
  sus2: () => 'sus2',
  '7sus4': () => '7sus4',
  '5': () => '5',
};

const MAJOR_STEPS = [iv.P1, iv.M2, iv.M3, iv.P4, iv.P5, iv.M6, iv.M7];

/** Root of a numeral: degrees count from the MAJOR scale of the tonic, so ♭VII, ♭III, ♭VI mean the same in any key. */
function numeralRoot(tonic: PitchClass, n: ParsedNumeral): PitchClass {
  const i = MAJOR_STEPS[n.degree];
  const p = transposePitch({ ...tonic, octave: 4 }, { steps: i.steps, semitones: i.semitones + n.accidental });
  return { step: p.step, alter: p.alter };
}

/**
 * Chord for a Roman numeral in a key. In minor keys, unaltered numerals are read against natural minor
 * (i, ii°, III, iv, v, VI, VII), except V/V7 and vii°, which are the harmonic-minor chords by convention.
 */
export function numeralToChord(key: Key, text: string): Pick<ChordSymbol, 'root' | 'kind'> | null {
  const n = parseNumeralText(text);
  if (!n) return null;
  let tonic = key.tonic;
  if (n.of) {
    // Secondary function: the target chord's root becomes a temporary tonic (major scale)
    const target = n.of;
    const tr = minorAware(key, target);
    tonic = tr;
  }
  const root = n.of ? numeralRoot(tonic, n) : minorAware(key, n);
  const kindFn = SUFFIX_KIND[n.suffix];
  if (!kindFn) return null;
  const kind = kindFn(n.upper);
  if (kind === null) return null;
  return { root, kind };
}

function minorAware(key: Key, n: ParsedNumeral): PitchClass {
  if (key.mode === 'major' || n.accidental !== 0) return numeralRoot(key.tonic, n);
  // Minor key, unaltered numeral: III, VI, VII sit a half step lower than in major
  const flat = [2, 5, 6].includes(n.degree) && !(n.degree === 6 && !n.upper); // vii° stays on the leading tone
  return numeralRoot(key.tonic, { ...n, accidental: flat ? -1 : 0 });
}

const KIND_SUFFIX: Partial<Record<ChordKind, (upper: string) => string>> = {
  '': (r) => r, m: (r) => r.toLowerCase(), '7': (r) => r + '7', m7: (r) => r.toLowerCase() + '7', maj7: (r) => r + 'maj7',
  mMaj7: (r) => r.toLowerCase() + 'maj7', dim: (r) => r.toLowerCase() + '°', dim7: (r) => r.toLowerCase() + '°7',
  m7b5: (r) => r.toLowerCase() + 'ø7', aug: (r) => r + '+', '6': (r) => r + '6', m6: (r) => r.toLowerCase() + '6',
  '9': (r) => r + '9', m9: (r) => r.toLowerCase() + '9', maj9: (r) => r + 'maj9', sus4: (r) => r + 'sus4', sus2: (r) => r + 'sus2',
  '7sus4': (r) => r + '7sus4', '5': (r) => r + '5', add9: (r) => r + 'add9',
};

/**
 * Roman numeral for a chord in a key (inverse of numeralToChord). Uses the plain numeral when the root
 * belongs to the key's (minor: natural or harmonic) scale, ♭/♯ otherwise, and names secondary dominants.
 */
export function analyzeChord(key: Key, c: Pick<ChordSymbol, 'root' | 'kind'>): { numeral: string; diatonic: boolean; note?: string } {
  const tonicMajor = scaleNotes(key.tonic, 'ionian');
  const natural = keyScale(key);
  let degree = natural.findIndex((p) => samePc(p, c.root));
  let acc = '';
  // Minor keys read numerals against natural minor (III, VI, VII need no ♭); major keys against major
  if (degree < 0) {
    // Leading tone in minor
    if (key.mode === 'minor' && samePc(c.root, tonicMajor[6])) degree = 6;
    else {
      degree = tonicMajor.findIndex((p) => p.step === c.root.step);
      const diff = pcSemitone(c.root) - pcSemitone(tonicMajor[degree]);
      const d = ((diff + 18) % 12) - 6;
      acc = d < 0 ? '♭'.repeat(-d) : '♯'.repeat(d);
    }
  }
  const fn = KIND_SUFFIX[c.kind] ?? ((r: string) => r + c.kind);
  // A dominant 7th on the tonic is the blues tonic (it also points to IV, but that is not how it's heard in a blues)
  if (degree === 0 && acc === '' && (c.kind === '7' || c.kind === '9') && key.mode === 'major') {
    return { numeral: fn(ROMAN[0]), diatonic: false, note: 'dominant 7th on the tonic: the blues I7 (it can also act as V7/IV)' };
  }
  const numeral = acc + fn(ROMAN[degree]);
  const diatonic = isDiatonic(key, c);
  let note: string | undefined;
  // Secondary dominants: a major or dominant-7th chord whose root is a fifth above a diatonic chord other than I
  if (!diatonic && (c.kind === '7' || c.kind === '')) {
    const target = transposePitch({ ...c.root, octave: 4 }, { steps: -4, semitones: -7 });
    const t = { step: target.step, alter: target.alter };
    const ti = natural.findIndex((p) => samePc(p, t));
    if (ti > 0) {
      const targetChord = diatonicTriad(key, ti);
      if (targetChord.kind !== 'dim') {
        const tn = KIND_SUFFIX[targetChord.kind]!(ROMAN[ti]);
        return { numeral: `${c.kind === '7' ? 'V7' : 'V'}/${tn}`, diatonic: false, note: `secondary dominant: it is the V of ${chordName(targetChord)}` };
      }
    }
  }
  if (!diatonic && key.mode === 'major') {
    const minorHome = scaleNotes(key.tonic, 'aeolian');
    if (chordTones(c).every((t) => minorHome.some((p) => samePc(p, t)))) note = `borrowed from ${pcName(key.tonic)} minor (modal interchange)`;
  }
  return { numeral, diatonic, note };
}

/** Diatonic triad on a degree (minor keys: natural minor, with V and vii° from harmonic minor). */
export function diatonicTriad(key: Key, degree: number): Pick<ChordSymbol, 'root' | 'kind'> {
  const scale = key.mode === 'minor' ? scaleNotes(key.tonic, 'aeolian') : scaleNotes(key.tonic, 'ionian');
  if (key.mode === 'minor' && (degree === 4 || degree === 6)) {
    const hm = scaleNotes(key.tonic, 'harmonic-minor');
    return degree === 4 ? { root: hm[4], kind: '' } : { root: hm[6], kind: 'dim' };
  }
  const r = scale[degree], t = scale[(degree + 2) % 7], f = scale[(degree + 4) % 7];
  const third = (pcSemitone(t) - pcSemitone(r) + 12) % 12;
  const fifth = (pcSemitone(f) - pcSemitone(r) + 12) % 12;
  return { root: r, kind: third === 4 ? (fifth === 8 ? 'aug' : '') : fifth === 6 ? 'dim' : 'm' };
}

/** All chord tones belong to the key's scale (minor: natural or harmonic minor). */
export function isDiatonic(key: Key, c: Pick<ChordSymbol, 'root' | 'kind'>): boolean {
  const scales = key.mode === 'major' ? [scaleNotes(key.tonic, 'ionian')] : [scaleNotes(key.tonic, 'aeolian'), scaleNotes(key.tonic, 'harmonic-minor')];
  return scales.some((sc) => chordTones(c).every((t) => sc.some((p) => samePc(p, t))));
}

// ---------------- Progressions ----------------

export interface ProgressionChord {
  id: string;
  /** Chord symbol text ("Dm7"), always stored; the numeral is derived from the key */
  symbol: string;
  /** Length in beats */
  beats: number;
}

export interface Progression {
  key: Key;
  chords: ProgressionChord[];
}

/** Parse a chord written as a numeral ("ii7", "V7/V", "♭VII") or a symbol ("Dm7"); returns the symbol text. */
export function resolveChordInput(key: Key, text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  if (/^(♭|b|♯|#)?(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)/.test(t) && !/^b[^IViv]/.test(t)) {
    const c = numeralToChord(key, t);
    if (c) return chordName(c);
  }
  const c = parseChord(t);
  return c ? chordName(c) : null;
}

export function progressionChords(p: Progression): (Pick<ChordSymbol, 'root' | 'kind' | 'bass'> & { id: string; beats: number; start: number; symbol: string })[] {
  let start = 0;
  return p.chords.map((c) => {
    const parsed = parseChord(c.symbol)!;
    const out = { ...parsed, id: c.id, beats: c.beats, start, symbol: c.symbol };
    start += c.beats;
    return out;
  });
}

/** Transpose every chord to a new tonic, keeping the numerals. */
export function transposeProgression(p: Progression, to: Key): Progression {
  const from = p.key;
  const fromMidi = pcSemitone(from.tonic);
  const steps = (['C', 'D', 'E', 'F', 'G', 'A', 'B'] as Step[]).indexOf(to.tonic.step) - (['C', 'D', 'E', 'F', 'G', 'A', 'B'] as Step[]).indexOf(from.tonic.step);
  const st = ((steps % 7) + 7) % 7;
  // Semitones of the interval with this many letter steps (E→E♭ is a diminished unison… spelled as −1, not +11)
  const base = [0, 2, 4, 5, 7, 9, 11][st];
  const delta = ((((pcSemitone(to.tonic) - fromMidi - base) % 12) + 18) % 12) - 6;
  const interval = { steps: st, semitones: base + delta };
  return {
    key: to,
    chords: p.chords.map((c) => {
      const ch = parseChord(c.symbol)!;
      const tr = (pc: PitchClass) => {
        const x = transposePitch({ ...pc, octave: 4 }, interval);
        return { step: x.step, alter: x.alter };
      };
      return { ...c, symbol: chordName({ root: tr(ch.root), kind: ch.kind, bass: ch.bass ? tr(ch.bass) : undefined }) };
    }),
  };
}

// ---------------- Chord–scale relationships ----------------

export interface ScaleChoice {
  root: PitchClass;
  scale: ScaleId;
  notes: PitchClass[];
  /** Chord tones (spelled) */
  chordTones: PitchClass[];
  /** Scale notes that are not chord tones, labelled (9, 11, 13 / ♭9...) */
  tensions: { pc: PitchClass; label: string }[];
  /** Notes to treat as passing tones over this chord, with the reason */
  avoid: { pc: PitchClass; reason: string }[];
  /** Why this scale fits this chord in this key */
  reason: string;
}

/** Tension names by semitones above the chord root (non-chord tones only) */
const TENSION_BY_SEMIS: Record<number, string> = { 1: '♭9', 2: '9', 3: '♯9', 4: '3', 5: '11', 6: '♯11', 7: '5', 8: '♭13', 9: '13', 10: '♭7', 11: '7', 0: 'R' };

function choice(chord: Pick<ChordSymbol, 'root' | 'kind'>, scale: ScaleId, reason: string, root = chord.root): ScaleChoice {
  const notes = scaleNotes(root, scale);
  const ct = chordTones(chord);
  const tensions: ScaleChoice['tensions'] = [];
  const avoid: ScaleChoice['avoid'] = [];
  notes.forEach((pc, i) => {
    if (ct.some((t) => samePc(t, pc))) return;
    const semis = (pcSemitone(pc) - pcSemitone(chord.root) + 12) % 12;
    // Over a minor chord, 3 semitones is its own 3rd (already a chord tone); over a major chord it's the ♯9
    const label = TENSION_BY_SEMIS[semis];
    tensions.push({ pc, label });
    // A half step above a chord tone (other than the root for a ♭9 on dominants), sustained, clashes
    const clashesWith = ct.find((t) => (pcSemitone(pc) - pcSemitone(t) + 12) % 12 === 1);
    if (clashesWith && !['altered', 'half-whole-diminished', 'whole-half-diminished', 'blues'].includes(scale)) {
      avoid.push({ pc, reason: `a half step above the chord's ${pcName(clashesWith)}: use it in passing, don't hold it` });
    }
  });
  return { root, scale, notes, chordTones: ct, tensions, avoid, reason };
}

/**
 * Scale choices for a chord in context, best first, each with an explanation. The first choice is the
 * "inside" sound: the key's own notes wherever possible, so moving between chords changes as little as possible.
 */
export function scalesForChord(key: Key, c: Pick<ChordSymbol, 'root' | 'kind'>, style?: string): ScaleChoice[] {
  const out: ScaleChoice[] = [];
  const a = analyzeChord(key, c);
  const keyName = keyLabel(key);
  const modeFromKey = (): ScaleId | null => {
    const major = key.mode === 'major' ? key.tonic : scaleNotes(key.tonic, 'aeolian')[2];
    const majorScale = scaleNotes(major, 'ionian');
    const i = majorScale.findIndex((p) => samePc(p, c.root));
    return i >= 0 ? (['ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian'] as ScaleId[])[i] : null;
  };
  const r = pcName(c.root);
  const parentName = key.mode === 'major' ? `${pcName(key.tonic)} major` : `${pcName(key.tonic)} natural minor`;
  // Dominant function: a dominant 7th, or the plain major V of a minor key (raised from harmonic minor)
  const dominant7 = c.kind === '7' || c.kind === '9' || c.kind === '7sus4' || (key.mode === 'minor' && c.kind === '' && a.numeral === 'V');

  if (a.diatonic && !(key.mode === 'minor' && dominant7)) {
    const m = modeFromKey();
    if (m && chordTones(c).every((t) => scaleNotes(c.root, m).some((p) => samePc(p, t)))) {
      const extra =
        m === 'mixolydian' ? ` The ♭7 of ${r} Mixolydian (${pcName(scaleNotes(c.root, m)[6])}) is the 7th of the ${a.numeral}: same notes, now heard against ${r}.`
        : m === 'dorian' ? ` Its natural 6th (${pcName(scaleNotes(c.root, m)[5])}) is what makes it Dorian rather than Aeolian.`
        : m === 'lydian' ? ` Its ♯4 (${pcName(scaleNotes(c.root, m)[3])}) is the key's 7th: it avoids the clash a natural 4th would make with the chord's 3rd.`
        : m === 'phrygian' ? ` Its ♭2 (${pcName(scaleNotes(c.root, m)[1])}) is a half step above the root: lean on chord tones.`
        : m === 'locrian' ? ' Its ♭2 is better as a passing tone; many players use Locrian ♮2 here.'
        : '';
      out.push(choice(c, m, `${chordName(c)} is ${a.numeral} in ${keyName}, so the key's own notes (${parentName}) work: from ${r} that is ${SCALES[m].name}.${extra}`));
    }
  }
  if (dominant7) {
    const target = transposePitch({ ...c.root, octave: 4 }, { steps: -4, semitones: -7 });
    const tpc = { step: target.step, alter: target.alter };
    const resolvesToMinor =
      (key.mode === 'minor' && samePc(tpc, key.tonic)) ||
      (a.numeral.startsWith('V7/') && /\/(ii|iii|vi)/.test(a.numeral));
    if (resolvesToMinor) {
      out.push(choice(c, 'phrygian-dominant', `${chordName(c)} resolves to a minor chord (${pcName(tpc)}m). Its ♭9 (${pcName(scaleNotes(c.root, 'phrygian-dominant')[1])}) and ♭13 (${pcName(scaleNotes(c.root, 'phrygian-dominant')[5])}) are the 5th and 3rd of that minor chord, so they lead straight into it. It is ${pcName(tpc)} harmonic minor starting on ${r}.`));
    }
    if (!resolvesToMinor && !out.some((o) => o.scale === 'mixolydian')) {
      out.push(choice(c, 'mixolydian', `${chordName(c)} is a dominant seventh chord (${a.numeral}${a.note ? `, ${a.note}` : ''}). Mixolydian is the major scale with a ♭7, exactly the chord's 1–3–5–♭7 plus 9, 11, 13.`));
    }
    if (style === 'blues' || (key.mode === 'major' && samePc(c.root, key.tonic))) {
      const blues = choice(c, 'blues', `Blues sound: the ${pcName(key.tonic)} blues scale, played over every chord of the blues without changing. Its ♭3 (${pcName(scaleNotes(key.tonic, 'blues')[1])}) rubs against the major 3rd of the I7: that friction is the style. Bend it up towards the 3rd.`, key.tonic);
      if (style === 'blues') out.unshift(blues);
      else out.push(blues);
    }
    if (style === 'jazz') {
      out.push(choice(c, 'altered', `In jazz, a V7 that resolves can take every altered tension (♭9, ♯9, ♭5, ♭13). The altered scale is melodic minor a half step above ${r}; it sounds "out" and then resolves.`));
      if (!samePc(tpc, key.tonic) && !resolvesToMinor) out.push(choice(c, 'lydian-dominant', `If the ${chordName(c)} doesn't resolve down a fifth (for example ♭VII7 or a tritone sub), the ♯11 of Lydian dominant avoids the clashing natural 11.`));
    }
  } else if (c.kind === 'm7b5') {
    if (!out.length) out.push(choice(c, 'locrian', `${chordName(c)} (${a.numeral}) is the ii of a minor key: Locrian matches its ♭5 and ♭7.`));
  } else if (c.kind === 'dim7') {
    out.push(choice(c, 'whole-half-diminished', `${chordName(c)} is symmetrical (minor 3rds all round). The whole–half diminished scale adds a note a whole step above each chord tone.`));
  } else if (c.kind === 'dim' && !out.length) {
    out.push(choice(c, 'locrian', `${chordName(c)} (${a.numeral}) works as a rootless dominant: treat it like the V7 a major third below.`));
  }
  if (!out.length) {
    // Non-diatonic major/minor chords: borrowed or chromatic
    const minorish = ['m', 'm7', 'm6', 'm9'].includes(c.kind);
    const id: ScaleId = minorish ? (c.kind === 'm6' ? 'dorian' : 'dorian') : c.kind === 'mMaj7' ? 'melodic-minor' : c.kind === 'aug' ? 'whole-half-diminished' : ['maj7', 'maj9', '6', '', 'add9'].includes(c.kind) ? 'lydian' : 'ionian';
    out.push(choice(c, id, `${chordName(c)} is outside ${keyName} (${a.numeral}${a.note ? `, ${a.note}` : ''}). ${SCALES[id].name} from ${r} fits all its chord tones; ${minorish ? 'Dorian keeps the minor colour without a dark ♭6.' : id === 'lydian' ? 'Lydian avoids the clashing natural 4th.' : ''} Change the notes you play exactly when the chord changes.`));
  }
  // Pentatonic: always available as a safe subset
  const minorChord = ['m', 'm7', 'm6', 'm9', 'mMaj7', 'm7b5', 'dim', 'dim7'].includes(c.kind);
  if (!minorChord && !['aug', 'dim', 'dim7'].includes(c.kind)) {
    out.push(choice(c, 'major-pentatonic', `${r} major pentatonic: five notes, all of them chord tones or smooth tensions (9, 13). No half steps, so nothing clashes; a good first pass.`));
  } else if (['m', 'm7', 'm9', 'm6'].includes(c.kind)) {
    out.push(choice(c, 'minor-pentatonic', `${r} minor pentatonic: root, ♭3, 4, 5, ♭7. Every note is a chord tone or an 11th, so nothing clashes.`));
  }
  // Deduplicate by scale and root
  return out.filter((o, i) => out.findIndex((x) => x.scale === o.scale && samePc(x.root, o.root)) === i);
}

// ---------------- Next-chord suggestions ----------------

export interface ChordSuggestion {
  numeral: string;
  symbol: string;
  reason: string;
}

/**
 * Common continuations from the last chord, by function (tonic → predominant → dominant → tonic), plus
 * a few colours. Deliberately not "the four pop chords": every suggestion states what it does.
 */
export function suggestNext(key: Key, last: Pick<ChordSymbol, 'root' | 'kind'> | null): ChordSuggestion[] {
  const major = key.mode === 'major';
  const s = (numeral: string, reason: string): ChordSuggestion | null => {
    const c = numeralToChord(key, numeral);
    return c ? { numeral, symbol: chordName(c), reason } : null;
  };
  if (!last) {
    return [s(major ? 'Imaj7' : 'i7', 'Start at home: the tonic sets the key before anything moves.'), s(major ? 'ii7' : 'iiø7', 'Start away from home (like many standards): the ear waits for the tonic.'), s(major ? 'IV' : 'iv', 'Start on the subdominant: an open, unresolved beginning.')].filter(Boolean) as ChordSuggestion[];
  }
  const a = analyzeChord(key, last);
  const n = a.numeral.replace(/maj7|7|ø7|°7|°|6|9|sus4|sus2|\+|5/g, '');
  const out: (ChordSuggestion | null)[] = [];
  if (a.numeral.startsWith('V7/') || a.numeral.startsWith('V/')) {
    const target = a.numeral.split('/')[1];
    out.push(s(target.includes('7') ? target : target + '7', `Resolve the secondary dominant down a fifth to ${target}, where it was pointing.`));
  }
  switch (n.toUpperCase()) {
    case 'I':
      out.push(s(major ? 'vi7' : 'VI', 'Tonic substitute: shares two notes with the tonic, so it moves without leaving home.'));
      out.push(s(major ? 'IV' : 'iv', 'Predominant: the first step away from home.'));
      out.push(s(major ? 'ii7' : 'iiø7', 'Predominant with more pull towards V (the start of a ii–V).'));
      out.push(s(major ? 'V7/ii' : 'V7/iv', 'Secondary dominant: borrows a leading tone to aim at the next chord.'));
      break;
    case 'II':
      out.push(s('V7', 'ii → V: the root falls a fifth and the 7th of ii falls a half step to the 3rd of V. The strongest predominant–dominant move.'));
      out.push(s('♭II7', 'Tritone substitute for V7: same 3rd and 7th swapped, bass slides by half step to the tonic.'));
      break;
    case 'IV':
      out.push(s('V7', 'Predominant → dominant: the bass steps up to V.'));
      out.push(s(major ? 'I' : 'i', 'Plagal motion ("amen"): softer than V–I.'));
      out.push(s(major ? 'iv' : 'iv6', major ? 'Minor iv borrowed from the parallel minor: its ♭6 falls by a half step to the 5th of I. Bittersweet.' : 'Dorian iv6: the natural 6th brightens the minor subdominant.'));
      out.push(s('ii7', 'Stay in predominant and approach V more strongly via ii.'));
      break;
    case 'V':
      out.push(s(major ? 'I' : 'i', 'Authentic cadence: the leading tone rises to the tonic, the 7th falls to the 3rd.'));
      out.push(s(major ? 'vi' : 'VI', 'Deceptive cadence: the bass steps up instead of falling to the tonic. Use it to extend a phrase.'));
      break;
    case 'VI':
      out.push(s(major ? 'ii7' : 'iiø7', 'Down a fifth to the predominant: a circle-of-fifths chain towards V.'));
      out.push(s(major ? 'IV' : 'iv', 'Down a third: smooth, two common tones.'));
      break;
    case 'III':
      out.push(s(major ? 'vi' : 'VI', 'Down a fifth: the start of a iii–vi–ii–V chain.'));
      out.push(s(major ? 'IV' : 'iv', 'Up a step to the predominant.'));
      break;
    case '♭VII':
    case 'VII':
      out.push(s(major ? 'I' : 'i', major ? 'Mixolydian / "backdoor" cadence: ♭VII → I resolves by step from below, rock and folk sound.' : 'Natural-minor cadence (VII → i): modal, without a leading tone.'));
      out.push(s(major ? 'IV' : 'VI', 'Keep descending by fourths/steps (♭VII → IV → I is a classic rock turnaround).'));
      break;
    case '♭VI':
      out.push(s('♭VII', '♭VI → ♭VII → I: the "Aeolian" rise to the tonic, epic and modal.'));
      out.push(s('V7', '♭VI → V: the bass falls a half step onto the dominant.'));
      break;
  }
  if (!out.filter(Boolean).length) out.push(s(major ? 'I' : 'i', 'Back to the tonic.'), s('V7', 'Head for the dominant.'));
  const seen = new Set<string>();
  return (out.filter(Boolean) as ChordSuggestion[]).filter((x) => !seen.has(x.symbol) && seen.add(x.symbol) && x.symbol !== chordName(last));
}
