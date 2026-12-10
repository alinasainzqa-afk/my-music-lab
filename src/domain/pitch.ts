export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export const STEPS: readonly Step[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const STEP_SEMITONES: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export interface Pitch {
  step: Step;
  /** -2 = double flat … +2 = double sharp */
  alter: number;
  /** Scientific octave: C4 = middle C = MIDI 60 */
  octave: number;
}

export function pitch(step: Step, octave: number, alter = 0): Pitch {
  return { step, alter, octave };
}

export function toMidi(p: Pitch): number {
  return (p.octave + 1) * 12 + STEP_SEMITONES[p.step] + p.alter;
}

/** Diatonic index (C0 = 0, D0 = 1 …) — used for interval and range math. */
export function diatonicIndex(p: Pitch): number {
  return p.octave * 7 + STEPS.indexOf(p.step);
}

export function fromDiatonicIndex(index: number, alter = 0): Pitch {
  const octave = Math.floor(index / 7);
  return { step: STEPS[((index % 7) + 7) % 7], alter, octave };
}

/** Natural (unaltered) semitone of a diatonic index. */
function naturalMidi(index: number): number {
  const p = fromDiatonicIndex(index);
  return toMidi(p);
}

/** Respell-free construction: the pitch on a given diatonic index that sounds `midi`. */
export function pitchOnIndex(index: number, midi: number): Pitch {
  return fromDiatonicIndex(index, midi - naturalMidi(index));
}

const SHARP_NAMES: [Step, number][] = [
  ['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0],
];
const FLAT_NAMES: [Step, number][] = [
  ['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0],
];

/** Default spelling of a MIDI number in a key (sharps for keyFifths >= 0). */
export function fromMidi(midi: number, keyFifths = 0): Pitch {
  const pc = ((midi % 12) + 12) % 12;
  const [step, alter] = (keyFifths >= 0 ? SHARP_NAMES : FLAT_NAMES)[pc];
  const octave = Math.floor((midi - STEP_SEMITONES[step] - alter) / 12) - 1;
  return { step, alter, octave };
}

/** Alteration that the key signature applies to a step. */
export function keyAlter(step: Step, keyFifths: number): number {
  const sharpOrder: Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
  const flatOrder: Step[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
  if (keyFifths > 0) return sharpOrder.indexOf(step) < keyFifths ? 1 : 0;
  if (keyFifths < 0) return flatOrder.indexOf(step) < -keyFifths ? -1 : 0;
  return 0;
}

export function pitchName(p: Pitch): string {
  const acc = p.alter === 0 ? '' : p.alter > 0 ? '♯'.repeat(p.alter) : '♭'.repeat(-p.alter);
  return `${p.step}${acc}${p.octave}`;
}

export function samePitch(a: Pitch, b: Pitch): boolean {
  return a.step === b.step && a.alter === b.alter && a.octave === b.octave;
}

/** Parse "C#4", "Bb3", "F##5", "Ebb2". */
export function parsePitch(s: string): Pitch {
  const m = /^([A-Ga-g])(#{1,2}|b{1,2}|♯|♭)?(-?\d+)$/.exec(s.trim());
  if (!m) throw new Error(`Invalid pitch "${s}"`);
  const acc = m[2] ?? '';
  const alter = acc.startsWith('#') || acc === '♯' ? acc.length : acc.startsWith('b') || acc === '♭' ? -acc.length : 0;
  return { step: m[1].toUpperCase() as Step, alter, octave: Number(m[3]) };
}

/**
 * Choose the octave for a letter so that it lands closest to `previous`
 * (MuseScore-style note entry). Uses diatonic distance, ties go upward.
 */
export function nearestOctave(step: Step, alter: number, previous: Pitch | null): Pitch {
  if (!previous) return { step, alter, octave: 4 };
  const prevIdx = diatonicIndex(previous);
  const s = STEPS.indexOf(step);
  let best: Pitch = { step, alter, octave: previous.octave };
  let bestDist = Infinity;
  for (const oct of [previous.octave - 1, previous.octave, previous.octave + 1]) {
    const d = oct * 7 + s - prevIdx;
    const dist = Math.abs(d) + (d < 0 ? 0.1 : 0);
    if (dist < bestDist) {
      bestDist = dist;
      best = { step, alter, octave: oct };
    }
  }
  return best;
}
