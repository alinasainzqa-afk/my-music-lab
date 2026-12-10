import { Pitch, Step, diatonicIndex, pitchOnIndex, toMidi } from './pitch';
import { Score } from './score';

/** Signed interval: diatonic steps + semitones (M3 up = {steps: 2, semitones: 4}). */
export interface Interval {
  steps: number;
  semitones: number;
}

export const INTERVALS: Record<string, Interval> = {
  P1: { steps: 0, semitones: 0 },
  m2: { steps: 1, semitones: 1 },
  M2: { steps: 1, semitones: 2 },
  m3: { steps: 2, semitones: 3 },
  M3: { steps: 2, semitones: 4 },
  P4: { steps: 3, semitones: 5 },
  A4: { steps: 3, semitones: 6 },
  d5: { steps: 4, semitones: 6 },
  P5: { steps: 4, semitones: 7 },
  m6: { steps: 5, semitones: 8 },
  M6: { steps: 5, semitones: 9 },
  m7: { steps: 6, semitones: 10 },
  M7: { steps: 6, semitones: 11 },
  P8: { steps: 7, semitones: 12 },
};

export function down(i: Interval): Interval {
  return { steps: -i.steps, semitones: -i.semitones };
}

export function transposePitch(p: Pitch, i: Interval): Pitch {
  return pitchOnIndex(diatonicIndex(p) + i.steps, toMidi(p) + i.semitones);
}

const STEP_FIFTHS: Record<Step, number> = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };
export function fifthsOf(p: Pitch): number {
  return STEP_FIFTHS[p.step] + 7 * p.alter;
}

/** Tonic pitch class of a key signature (octave irrelevant). */
function tonic(keyFifths: number, mode: 'major' | 'minor'): Pitch {
  const f = mode === 'major' ? keyFifths : keyFifths + 3;
  const order: Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
  const idx = ((f + 1) % 7 + 7) % 7;
  const alter = Math.floor((f + 1) / 7);
  return { step: order[idx], alter, octave: 4 };
}

/**
 * Transpose a whole score by an interval. If the resulting key would need more than
 * 7 sharps/flats, the interval is respelled enharmonically (e.g. A1 → m2), as engravers do.
 * Returns the interval actually used.
 */
export function transposeScore(s: Score, interval: Interval): { score: Score; used: Interval } {
  let i = interval;
  const keyAfter = (iv: Interval) => {
    const t = transposePitch(tonic(s.keyFifths, s.mode), iv);
    return fifthsOf(t) - (s.mode === 'minor' ? 3 : 0);
  };
  let k = keyAfter(i);
  if (k > 7) {
    i = { steps: i.steps + 1, semitones: i.semitones };
    k = keyAfter(i);
  } else if (k < -7) {
    i = { steps: i.steps - 1, semitones: i.semitones };
    k = keyAfter(i);
  }
  const score: Score = {
    ...s,
    keyFifths: k,
    ...(s.chords ? { chords: s.chords.map((c) => transposeChordSymbol(c, i)) } : {}),
    parts: s.parts.map((p) => ({
      ...p,
      measures: p.measures.map((m) => ({
        ...m,
        events: m.events.map((e) => {
          if (e.kind !== 'note') return e;
          // Explicit frets no longer match the new pitches: drop them, TAB is recomputed.
          const { frets: _f, ...n } = e;
          return { ...n, pitches: e.pitches.map((x) => transposePitch(x, i)) };
        }),
      })),
    })),
  };
  return { score, used: i };
}

function transposeChordSymbol<T extends { root: { step: Step; alter: number }; bass?: { step: Step; alter: number } }>(c: T, iv: Interval): T {
  const tp = (p: { step: Step; alter: number }) => {
    const q = transposePitch({ ...p, octave: 4 }, iv);
    return { step: q.step, alter: q.alter };
  };
  return { ...c, root: tp(c.root), ...(c.bass ? { bass: tp(c.bass) } : {}) };
}
