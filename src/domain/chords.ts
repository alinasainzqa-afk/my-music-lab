/** Chord symbols: parsing, display, spelled chord tones, MusicXML kind mapping. */
import { Pitch, Step } from './pitch';
import { Interval, transposePitch } from './transpose';

export interface PitchClass {
  step: Step;
  alter: number;
}

export type ChordKind =
  | '' | 'm' | '7' | 'maj7' | 'm7' | 'mMaj7' | 'dim' | 'dim7' | 'm7b5' | 'aug'
  | 'sus2' | 'sus4' | '7sus4' | '6' | 'm6' | '9' | 'maj9' | 'm9' | 'add9' | '5';

export interface ChordSymbol {
  id: string;
  measureIndex: number;
  /** Ticks from the start of the measure */
  offset: number;
  root: PitchClass;
  kind: ChordKind;
  bass?: PitchClass;
}

const I = (steps: number, semitones: number): Interval => ({ steps, semitones });
const R = I(0, 0), m3 = I(2, 3), M3 = I(2, 4), d5 = I(4, 6), P5 = I(4, 7), A5 = I(4, 8);
const m7 = I(6, 10), M7 = I(6, 11), d7 = I(6, 9), M6 = I(5, 9), M2 = I(1, 2), P4 = I(3, 5), M9 = I(8, 14);

interface KindInfo {
  /** Chord tones as intervals above the root (spelling-correct) */
  tones: Interval[];
  /** MusicXML <kind> value */
  xml: string;
  /** Extra MusicXML <degree> additions (value, alter) for kinds MusicXML has no name for */
  degrees?: [number, number][];
  name: string;
}

export const CHORD_KINDS: Record<ChordKind, KindInfo> = {
  '': { tones: [R, M3, P5], xml: 'major', name: 'tríada mayor' },
  m: { tones: [R, m3, P5], xml: 'minor', name: 'tríada menor' },
  '7': { tones: [R, M3, P5, m7], xml: 'dominant', name: 'séptima de dominante' },
  maj7: { tones: [R, M3, P5, M7], xml: 'major-seventh', name: 'séptima mayor' },
  m7: { tones: [R, m3, P5, m7], xml: 'minor-seventh', name: 'menor con séptima' },
  mMaj7: { tones: [R, m3, P5, M7], xml: 'major-minor', name: 'menor con séptima mayor' },
  dim: { tones: [R, m3, d5], xml: 'diminished', name: 'tríada disminuida' },
  dim7: { tones: [R, m3, d5, d7], xml: 'diminished-seventh', name: 'séptima disminuida' },
  m7b5: { tones: [R, m3, d5, m7], xml: 'half-diminished', name: 'semidisminuido' },
  aug: { tones: [R, M3, A5], xml: 'augmented', name: 'tríada aumentada' },
  sus2: { tones: [R, M2, P5], xml: 'suspended-second', name: 'suspendido de segunda' },
  sus4: { tones: [R, P4, P5], xml: 'suspended-fourth', name: 'suspendido de cuarta' },
  '7sus4': { tones: [R, P4, P5, m7], xml: 'suspended-fourth', degrees: [[7, -1]], name: 'séptima de dominante sus4' },
  '6': { tones: [R, M3, P5, M6], xml: 'major-sixth', name: 'mayor con sexta' },
  m6: { tones: [R, m3, P5, M6], xml: 'minor-sixth', name: 'menor con sexta' },
  '9': { tones: [R, M3, P5, m7, M9], xml: 'dominant-ninth', name: 'novena de dominante' },
  maj9: { tones: [R, M3, P5, M7, M9], xml: 'major-ninth', name: 'novena mayor' },
  m9: { tones: [R, m3, P5, m7, M9], xml: 'minor-ninth', name: 'menor con novena' },
  add9: { tones: [R, M3, P5, M9], xml: 'major', degrees: [[9, 0]], name: 'mayor con novena agregada' },
  '5': { tones: [R, P5], xml: 'power', name: 'power chord (quinta)' },
};

const ALIASES: Record<string, ChordKind> = {
  '': '', M: '', maj: '', m: 'm', min: 'm', '-': 'm', mi: 'm',
  '7': '7', dom7: '7', maj7: 'maj7', M7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', ma7: 'maj7',
  m7: 'm7', min7: 'm7', '-7': 'm7', mi7: 'm7', mMaj7: 'mMaj7', mM7: 'mMaj7', 'm(maj7)': 'mMaj7', '-Δ7': 'mMaj7',
  dim: 'dim', '°': 'dim', o: 'dim', dim7: 'dim7', '°7': 'dim7', o7: 'dim7',
  m7b5: 'm7b5', 'm7♭5': 'm7b5', 'ø': 'm7b5', 'ø7': 'm7b5', '-7b5': 'm7b5',
  aug: 'aug', '+': 'aug', sus2: 'sus2', sus4: 'sus4', sus: 'sus4', '7sus4': '7sus4', '7sus': '7sus4',
  '6': '6', m6: 'm6', '-6': 'm6', '9': '9', maj9: 'maj9', M9: 'maj9', 'Δ9': 'maj9', m9: 'm9', '-9': 'm9', add9: 'add9', '5': '5',
};

function parseAcc(a: string | undefined): number {
  if (!a) return 0;
  return a === '#' || a === '♯' ? 1 : -1;
}

/** Parse "Am7", "F#m7b5", "Bb/D", "C7sus4", "Gmaj7", "E°7". Returns null if not understood. */
export function parseChord(text: string): Omit<ChordSymbol, 'id' | 'measureIndex' | 'offset'> | null {
  const m = /^\s*([A-Ga-g])(#|b|♯|♭)?([^/\s]*)(?:\/([A-Ga-g])(#|b|♯|♭)?)?\s*$/.exec(text);
  if (!m) return null;
  const kind = ALIASES[m[3]];
  if (kind === undefined) return null;
  const out: Omit<ChordSymbol, 'id' | 'measureIndex' | 'offset'> = {
    root: { step: m[1].toUpperCase() as Step, alter: parseAcc(m[2]) },
    kind,
  };
  if (m[4]) out.bass = { step: m[4].toUpperCase() as Step, alter: parseAcc(m[5]) };
  return out;
}

const accText = (a: number) => (a > 0 ? '♯'.repeat(a) : '♭'.repeat(-a));

/** Letter name, for chord symbols (cifrado americano): "B♭" */
export function pcName(p: PitchClass): string {
  return p.step + accText(p.alter);
}

const SOLFEO: Record<Step, string> = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };

/** Solfège name, for single notes in prose and on the instruments: "Si♭" */
export function nota(p: PitchClass): string {
  return SOLFEO[p.step] + accText(p.alter);
}

/** Solfège name with octave (scientific numbering, Do4 = middle C): "Si♭3" */
export function notaOct(p: PitchClass & { octave: number }): string {
  return nota(p) + p.octave;
}

export function chordName(c: Pick<ChordSymbol, 'root' | 'kind' | 'bass'>): string {
  const suffix = c.kind.replace('b5', '♭5');
  return pcName(c.root) + suffix + (c.bass ? '/' + pcName(c.bass) : '');
}

/** Spelled chord tones (pitch classes), root first. */
export function chordTones(c: Pick<ChordSymbol, 'root' | 'kind'>): PitchClass[] {
  const root: Pitch = { ...c.root, octave: 4 };
  return CHORD_KINDS[c.kind].tones.map((iv) => {
    const p = transposePitch(root, iv);
    return { step: p.step, alter: p.alter };
  });
}

export function pcSemitone(p: PitchClass): number {
  const base: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  return (((base[p.step] + p.alter) % 12) + 12) % 12;
}
