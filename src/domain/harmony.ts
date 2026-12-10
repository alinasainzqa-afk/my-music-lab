/**
 * Tonal harmony for improvisation and composition: keys, spelled scales and modes, Roman numerals,
 * chord–scale choices with explanations, and next-chord suggestions with their reasons.
 * Everything is spelled (C♯ ≠ D♭): scales and chords are built from intervals, not semitones.
 */
import { ChordKind, ChordSymbol, PitchClass, chordName, chordTones, nota, parseChord, pcSemitone } from './chords';
import { Step } from './pitch';
import { Interval, transposePitch } from './transpose';

export type KeyMode = 'major' | 'minor';
export interface Key {
  tonic: PitchClass;
  mode: KeyMode;
}

export const keyLabel = (k: Key) => `${nota(k.tonic)} ${k.mode === 'major' ? 'mayor' : 'menor'}`;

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
  ionian: { id: 'ionian', name: 'Jónico (mayor)', intervals: [iv.P1, iv.M2, iv.M3, iv.P4, iv.P5, iv.M6, iv.M7], degrees: deg('1', '2', '3', '4', '5', '6', '7'), character: 'luminoso, asentado' },
  dorian: { id: 'dorian', name: 'Dórico', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '2', '♭3', '4', '5', '6', '♭7'), character: 'menor con la 6ª alzada: fresco, abierto' },
  phrygian: { id: 'phrygian', name: 'Frigio', intervals: [iv.P1, iv.m2, iv.m3, iv.P4, iv.P5, iv.m6, iv.m7], degrees: deg('1', '♭2', '♭3', '4', '5', '♭6', '♭7'), character: 'oscuro, con el ♭2 de sabor español' },
  lydian: { id: 'lydian', name: 'Lidio', intervals: [iv.P1, iv.M2, iv.M3, iv.A4, iv.P5, iv.M6, iv.M7], degrees: deg('1', '2', '3', '♯4', '5', '6', '7'), character: 'mayor con un ♯4 que flota' },
  mixolydian: { id: 'mixolydian', name: 'Mixolidio', intervals: [iv.P1, iv.M2, iv.M3, iv.P4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '2', '3', '4', '5', '6', '♭7'), character: 'mayor con ♭7: blusero, rockero' },
  aeolian: { id: 'aeolian', name: 'Eólico (menor natural)', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.m6, iv.m7], degrees: deg('1', '2', '♭3', '4', '5', '♭6', '♭7'), character: 'el menor de siempre, un poco triste' },
  locrian: { id: 'locrian', name: 'Locrio', intervals: [iv.P1, iv.m2, iv.m3, iv.P4, iv.d5, iv.m6, iv.m7], degrees: deg('1', '♭2', '♭3', '4', '♭5', '♭6', '♭7'), character: 'inestable, sobre una 5ª disminuida' },
  'harmonic-minor': { id: 'harmonic-minor', name: 'Menor armónica', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.m6, iv.M7], degrees: deg('1', '2', '♭3', '4', '5', '♭6', '7'), character: 'menor con sensible; el salto ♭6–7 suena exótico' },
  'phrygian-dominant': { id: 'phrygian-dominant', name: 'Frigio dominante (5º modo de la menor armónica)', intervals: [iv.P1, iv.m2, iv.M3, iv.P4, iv.P5, iv.m6, iv.m7], degrees: deg('1', '♭2', '3', '4', '5', '♭6', '♭7'), character: 'un dominante que tira fuerte hacia un acorde menor' },
  'melodic-minor': { id: 'melodic-minor', name: 'Menor melódica (jazz)', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.P5, iv.M6, iv.M7], degrees: deg('1', '2', '♭3', '4', '5', '6', '7'), character: 'menor con la mitad de arriba mayor' },
  'lydian-dominant': { id: 'lydian-dominant', name: 'Lidio dominante', intervals: [iv.P1, iv.M2, iv.M3, iv.A4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '2', '3', '♯4', '5', '6', '♭7'), character: 'un dominante que no resuelve una quinta abajo' },
  altered: { id: 'altered', name: 'Alterada (7º modo de la menor melódica)', intervals: [iv.P1, iv.m2, I(1, 3), iv.M3, iv.d5, iv.m6, iv.m7], degrees: deg('1', '♭9', '♯9', '3', '♭5', '♭13', '♭7'), character: 'máxima tensión antes de resolver' },
  'major-pentatonic': { id: 'major-pentatonic', name: 'Pentatónica mayor', intervals: [iv.P1, iv.M2, iv.M3, iv.P5, iv.M6], degrees: deg('1', '2', '3', '5', '6'), character: 'sin semitonos: segura, abierta, country/folk' },
  'minor-pentatonic': { id: 'minor-pentatonic', name: 'Pentatónica menor', intervals: [iv.P1, iv.m3, iv.P4, iv.P5, iv.m7], degrees: deg('1', '♭3', '4', '5', '♭7'), character: 'la caballito de batalla del rock y el blues' },
  blues: { id: 'blues', name: 'Escala de blues', intervals: [iv.P1, iv.m3, iv.P4, iv.d5, iv.P5, iv.m7], degrees: deg('1', '♭3', '4', '♭5', '5', '♭7'), character: 'pentatónica menor más la blue note' },
  'whole-half-diminished': { id: 'whole-half-diminished', name: 'Disminuida (tono–semitono)', intervals: [iv.P1, iv.M2, iv.m3, iv.P4, iv.d5, iv.m6, iv.d7, iv.M7], degrees: deg('1', '2', '♭3', '4', '♭5', '♭6', '𝄫7', '7'), character: 'simétrica; va sobre un acorde de séptima disminuida' },
  'half-whole-diminished': { id: 'half-whole-diminished', name: 'Disminuida dominante (semitono–tono)', intervals: [iv.P1, iv.m2, I(1, 3), iv.M3, iv.A4, iv.P5, iv.M6, iv.m7], degrees: deg('1', '♭9', '♯9', '3', '♯11', '5', '13', '♭7'), character: 'un dominante con ♭9, ♯9, ♯11 y 13' },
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
    return { numeral: fn(ROMAN[0]), diatonic: false, note: 'séptima de dominante sobre la tónica: el I7 del blues (también puede funcionar como V7/IV)' };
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
        return { numeral: `${c.kind === '7' ? 'V7' : 'V'}/${tn}`, diatonic: false, note: `dominante secundario: es el V de ${chordName(targetChord)}` };
      }
    }
  }
  if (!diatonic && key.mode === 'major') {
    const minorHome = scaleNotes(key.tonic, 'aeolian');
    if (chordTones(c).every((t) => minorHome.some((p) => samePc(p, t)))) note = `prestado de ${nota(key.tonic)} menor (intercambio modal)`;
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
      avoid.push({ pc, reason: `está a un semitono del ${nota(clashesWith)} del acorde: usala de paso, no la sostengas` });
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
  const r = nota(c.root);
  const parentName = key.mode === 'major' ? `${nota(key.tonic)} mayor` : `${nota(key.tonic)} menor natural`;
  // Dominant function: a dominant 7th, or the plain major V of a minor key (raised from harmonic minor)
  const dominant7 = c.kind === '7' || c.kind === '9' || c.kind === '7sus4' || (key.mode === 'minor' && c.kind === '' && a.numeral === 'V');

  if (a.diatonic && !(key.mode === 'minor' && dominant7)) {
    const m = modeFromKey();
    if (m && chordTones(c).every((t) => scaleNotes(c.root, m).some((p) => samePc(p, t)))) {
      const extra =
        m === 'mixolydian' ? ` La ♭7 de ${r} mixolidio (${nota(scaleNotes(c.root, m)[6])}) es la 7ª del ${a.numeral}: las mismas notas, ahora escuchadas sobre ${r}.`
        : m === 'dorian' ? ` Su 6ª natural (${nota(scaleNotes(c.root, m)[5])}) es lo que lo hace dórico y no eólico.`
        : m === 'lydian' ? ` Su ♯4 (${nota(scaleNotes(c.root, m)[3])}) es la 7ª de la tonalidad: evita el choque que haría una 4ª natural con la 3ª del acorde.`
        : m === 'phrygian' ? ` Su ♭2 (${nota(scaleNotes(c.root, m)[1])}) está a un semitono de la fundamental: apoyate en las notas del acorde.`
        : m === 'locrian' ? ' Su ♭2 queda mejor como nota de paso; muchos usan locrio ♮2 acá.'
        : '';
      out.push(choice(c, m, `${chordName(c)} es el ${a.numeral} en ${keyName}, así que sirven las notas de la tonalidad (${parentName}): desde ${r}, eso es ${SCALES[m].name.toLowerCase()}.${extra}`));
    }
  }
  if (dominant7) {
    const target = transposePitch({ ...c.root, octave: 4 }, { steps: -4, semitones: -7 });
    const tpc = { step: target.step, alter: target.alter };
    const resolvesToMinor =
      (key.mode === 'minor' && samePc(tpc, key.tonic)) ||
      (a.numeral.startsWith('V7/') && /\/(ii|iii|vi)/.test(a.numeral));
    if (resolvesToMinor) {
      out.push(choice(c, 'phrygian-dominant', `${chordName(c)} resuelve en un acorde menor (${chordName({ root: tpc, kind: 'm' })}). Su ♭9 (${nota(scaleNotes(c.root, 'phrygian-dominant')[1])}) y su ♭13 (${nota(scaleNotes(c.root, 'phrygian-dominant')[5])}) son la 5ª y la 3ª de ese acorde menor, así que llevan directo a él. Es ${nota(tpc)} menor armónica empezando en ${r}.`));
    }
    if (!resolvesToMinor && !out.some((o) => o.scale === 'mixolydian')) {
      out.push(choice(c, 'mixolydian', `${chordName(c)} es un acorde de séptima de dominante (${a.numeral}${a.note ? `, ${a.note}` : ''}). Mixolidio es la escala mayor con ♭7: exactamente el 1–3–5–♭7 del acorde más 9, 11 y 13.`));
    }
    if (style === 'blues' || (key.mode === 'major' && samePc(c.root, key.tonic))) {
      const blues = choice(c, 'blues', `Sonido blues: la escala de blues de ${nota(key.tonic)}, tocada sobre todos los acordes del blues sin cambiar. Su ♭3 (${nota(scaleNotes(key.tonic, 'blues')[1])}) roza contra la 3ª mayor del I7: esa fricción es el estilo. Estirala hacia la 3ª.`, key.tonic);
      if (style === 'blues') out.unshift(blues);
      else out.push(blues);
    }
    if (style === 'jazz') {
      out.push(choice(c, 'altered', `En jazz, un V7 que resuelve admite todas las tensiones alteradas (♭9, ♯9, ♭5, ♭13). La escala alterada es la menor melódica un semitono arriba de ${r}; suena "afuera" y después resuelve.`));
      if (!samePc(tpc, key.tonic) && !resolvesToMinor) out.push(choice(c, 'lydian-dominant', `Si el ${chordName(c)} no resuelve una quinta abajo (por ejemplo un ♭VII7 o un sustituto tritonal), el ♯11 del lidio dominante evita el choque de la 11 natural.`));
    }
  } else if (c.kind === 'm7b5') {
    if (!out.length) out.push(choice(c, 'locrian', `${chordName(c)} (${a.numeral}) es el ii de una tonalidad menor: el locrio coincide con su ♭5 y su ♭7.`));
  } else if (c.kind === 'dim7') {
    out.push(choice(c, 'whole-half-diminished', `${chordName(c)} es simétrico (todo terceras menores). La disminuida tono–semitono agrega una nota un tono arriba de cada nota del acorde.`));
  } else if (c.kind === 'dim' && !out.length) {
    out.push(choice(c, 'locrian', `${chordName(c)} (${a.numeral}) funciona como un dominante sin fundamental: tratalo como el V7 una tercera mayor abajo.`));
  }
  if (!out.length) {
    // Non-diatonic major/minor chords: borrowed or chromatic
    const minorish = ['m', 'm7', 'm6', 'm9'].includes(c.kind);
    const id: ScaleId = minorish ? (c.kind === 'm6' ? 'dorian' : 'dorian') : c.kind === 'mMaj7' ? 'melodic-minor' : c.kind === 'aug' ? 'whole-half-diminished' : ['maj7', 'maj9', '6', '', 'add9'].includes(c.kind) ? 'lydian' : 'ionian';
    out.push(choice(c, id, `${chordName(c)} está fuera de ${keyName} (${a.numeral}${a.note ? `, ${a.note}` : ''}). ${SCALES[id].name} desde ${r} contiene todas sus notas; ${minorish ? 'el dórico mantiene el color menor sin la ♭6 oscura.' : id === 'lydian' ? 'el lidio evita el choque de la 4ª natural.' : ''} Cambiá las notas justo cuando cambia el acorde.`));
  }
  // Pentatonic: always available as a safe subset
  const minorChord = ['m', 'm7', 'm6', 'm9', 'mMaj7', 'm7b5', 'dim', 'dim7'].includes(c.kind);
  if (!minorChord && !['aug', 'dim', 'dim7'].includes(c.kind)) {
    out.push(choice(c, 'major-pentatonic', `Pentatónica mayor de ${r}: cinco notas, todas del acorde o tensiones suaves (9, 13). Sin semitonos, así que nada choca: buena para una primera pasada.`));
  } else if (['m', 'm7', 'm9', 'm6'].includes(c.kind)) {
    out.push(choice(c, 'minor-pentatonic', `Pentatónica menor de ${r}: fundamental, ♭3, 4, 5, ♭7. Cada nota es del acorde o una 11ª, así que nada choca.`));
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
    return [s(major ? 'Imaj7' : 'i7', 'Empezar en casa: la tónica establece la tonalidad antes de que algo se mueva.'), s(major ? 'ii7' : 'iiø7', 'Empezar lejos de casa (como muchos standards): el oído se queda esperando la tónica.'), s(major ? 'IV' : 'iv', 'Empezar en la subdominante: un comienzo abierto, sin resolver.')].filter(Boolean) as ChordSuggestion[];
  }
  const a = analyzeChord(key, last);
  const n = a.numeral.replace(/maj7|7|ø7|°7|°|6|9|sus4|sus2|\+|5/g, '');
  const out: (ChordSuggestion | null)[] = [];
  if (a.numeral.startsWith('V7/') || a.numeral.startsWith('V/')) {
    const target = a.numeral.split('/')[1];
    out.push(s(target.includes('7') ? target : target + '7', `Resolver el dominante secundario una quinta abajo, en ${target}, que es adonde apuntaba.`));
  }
  switch (n.toUpperCase()) {
    case 'I':
      out.push(s(major ? 'vi7' : 'VI', 'Sustituto de tónica: comparte dos notas con la tónica, así que se mueve sin irse de casa.'));
      out.push(s(major ? 'IV' : 'iv', 'Predominante: el primer paso fuera de casa.'));
      out.push(s(major ? 'ii7' : 'iiø7', 'Predominante con más tirón hacia el V (el comienzo de un ii–V).'));
      out.push(s(major ? 'V7/ii' : 'V7/iv', 'Dominante secundario: toma prestada una sensible para apuntar al acorde siguiente.'));
      break;
    case 'II':
      out.push(s('V7', 'ii → V: la fundamental baja una quinta y la 7ª del ii baja un semitono a la 3ª del V. El movimiento predominante–dominante más fuerte.'));
      out.push(s('♭II7', 'Sustituto tritonal del V7: la misma 3ª y 7ª intercambiadas; el bajo baja por semitono a la tónica.'));
      break;
    case 'IV':
      out.push(s('V7', 'Predominante → dominante: el bajo sube por grado al V.'));
      out.push(s(major ? 'I' : 'i', 'Movimiento plagal (el "amén"): más suave que V–I.'));
      out.push(s(major ? 'iv' : 'iv6', major ? 'iv menor prestado del homónimo menor: su ♭6 baja un semitono a la 5ª del I. Agridulce.' : 'iv6 dórico: la 6ª natural ilumina la subdominante menor.'));
      out.push(s('ii7', 'Quedarse en la predominante y llegar al V con más fuerza pasando por el ii.'));
      break;
    case 'V':
      out.push(s(major ? 'I' : 'i', 'Cadencia auténtica: la sensible sube a la tónica y la 7ª baja a la 3ª.'));
      out.push(s(major ? 'vi' : 'VI', 'Cadencia rota: el bajo sube un grado en vez de caer a la tónica. Sirve para estirar una frase.'));
      break;
    case 'VI':
      out.push(s(major ? 'ii7' : 'iiø7', 'Una quinta abajo, a la predominante: una cadena por círculo de quintas hacia el V.'));
      out.push(s(major ? 'IV' : 'iv', 'Una tercera abajo: suave, con dos notas en común.'));
      break;
    case 'III':
      out.push(s(major ? 'vi' : 'VI', 'Una quinta abajo: el comienzo de una cadena iii–vi–ii–V.'));
      out.push(s(major ? 'IV' : 'iv', 'Un grado arriba, a la predominante.'));
      break;
    case '♭VII':
    case 'VII':
      out.push(s(major ? 'I' : 'i', major ? 'Cadencia mixolidia o "backdoor": ♭VII → I resuelve por grado desde abajo; sonido de rock y folk.' : 'Cadencia de menor natural (VII → i): modal, sin sensible.'));
      out.push(s(major ? 'IV' : 'VI', 'Seguir bajando por cuartas o grados (♭VII → IV → I es un turnaround clásico del rock).'));
      break;
    case '♭VI':
      out.push(s('♭VII', '♭VI → ♭VII → I: la subida "eólica" a la tónica, épica y modal.'));
      out.push(s('V7', '♭VI → V: el bajo cae un semitono sobre el dominante.'));
      break;
  }
  if (!out.filter(Boolean).length) out.push(s(major ? 'I' : 'i', 'Volver a la tónica.'), s('V7', 'Ir hacia el dominante.'));
  const seen = new Set<string>();
  return (out.filter(Boolean) as ChordSuggestion[]).filter((x) => !seen.has(x.symbol) && seen.add(x.symbol) && x.symbol !== chordName(last));
}
