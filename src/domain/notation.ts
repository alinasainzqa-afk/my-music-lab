/** Derived engraving information: accidental display and beaming. Never stored. */
import { DurationType, TimeSignature, beatGroupTicks } from './duration';
import { keyAlter } from './pitch';
import { Measure, onsets } from './score';

export type AccidentalSign = 'sharp' | 'flat' | 'natural' | 'double-sharp' | 'flat-flat';

function sign(alter: number): AccidentalSign {
  switch (alter) {
    case 1: return 'sharp';
    case -1: return 'flat';
    case 2: return 'double-sharp';
    case -2: return 'flat-flat';
    default: return 'natural';
  }
}

/**
 * For each note (by id) and each of its pitches: the accidental to print, or null.
 * Standard rule: an accidental lasts until the barline, for that staff position (step+octave).
 */
export function accidentalsForMeasure(m: Measure, keyFifths: number): Map<string, (AccidentalSign | null)[]> {
  const state = new Map<string, number>();
  const out = new Map<string, (AccidentalSign | null)[]>();
  for (const e of m.events) {
    if (e.kind !== 'note') continue;
    out.set(
      e.id,
      e.pitches.map((p) => {
        const key = `${p.step}${p.octave}`;
        const current = state.has(key) ? state.get(key)! : keyAlter(p.step, keyFifths);
        state.set(key, p.alter);
        return p.alter === current ? null : sign(p.alter);
      }),
    );
  }
  return out;
}

export type BeamValue = 'begin' | 'continue' | 'end' | 'forward hook' | 'backward hook';

const BEAM_LEVELS: Partial<Record<DurationType, number>> = { eighth: 1, '16th': 2, '32nd': 3 };

/** Beams per note id: array indexed by beam level - 1. Groups never cross beat groups; rests break beams. */
export function beamsForMeasure(m: Measure, ts: TimeSignature): Map<string, BeamValue[]> {
  const out = new Map<string, BeamValue[]>();
  const starts = onsets(m, ts);
  const group = beatGroupTicks(ts);
  const runs: number[][] = [];
  let run: number[] = [];
  let runGroup = -1;
  m.events.forEach((e, i) => {
    const level = e.kind === 'note' ? BEAM_LEVELS[e.duration.type] ?? 0 : 0;
    const g = Math.floor(starts[i] / group);
    if (level === 0 || g !== runGroup) {
      if (run.length > 1) runs.push(run);
      run = [];
    }
    if (level > 0) {
      run.push(i);
      runGroup = g;
    } else runGroup = -1;
  });
  if (run.length > 1) runs.push(run);

  for (const r of runs) {
    const levels = r.map((i) => BEAM_LEVELS[(m.events[i] as { duration: { type: DurationType } }).duration.type]!);
    const beams: BeamValue[][] = r.map(() => []);
    for (let L = 1; L <= 3; L++) {
      let k = 0;
      while (k < r.length) {
        if (levels[k] < L) { k++; continue; }
        let end = k;
        while (end + 1 < r.length && levels[end + 1] >= L) end++;
        if (L === 1 || end > k) {
          for (let x = k; x <= end; x++) beams[x][L - 1] = x === k ? 'begin' : x === end ? 'end' : 'continue';
        } else {
          beams[k][L - 1] = k === 0 ? 'forward hook' : 'backward hook';
        }
        k = end + 1;
      }
    }
    r.forEach((i, x) => out.set(m.events[i].id, beams[x]));
  }
  return out;
}
