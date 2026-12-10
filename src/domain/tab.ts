/**
 * Tablature: choose a string/fret for every note of a fretted part.
 * Strings use MusicXML numbering (1 = highest string). Derived, never stored,
 * unless a note carries explicit `frets` (e.g. a generated guitar voicing).
 */
import { getInstrument } from './instruments';
import { Pitch, toMidi } from './pitch';
import { FretPosition, Part } from './score';

/** Largest fret stretch (between fretted notes) considered playable in one chord. */
export const MAX_SPAN = 4;

function candidates(midi: number, open: number[], maxFret: number): FretPosition[] {
  const out: FretPosition[] = [];
  open.forEach((o, i) => {
    const fret = midi - o;
    if (fret >= 0 && fret <= maxFret) out.push({ string: open.length - i, fret });
  });
  return out;
}

function cost(pos: FretPosition[], hand: number): number {
  const fretted = pos.filter((p) => p.fret > 0).map((p) => p.fret);
  if (!fretted.length) return 0.5; // all open strings: cheap
  const lo = Math.min(...fretted);
  const hi = Math.max(...fretted);
  if (hi - lo > MAX_SPAN - 1) return Infinity;
  const centre = (lo + hi) / 2;
  return Math.abs(centre - hand) + (hi - lo) * 0.3 + lo * 0.05;
}

/** Best string/fret set for simultaneous pitches, or null if unplayable. */
export function bestPositions(pitches: Pitch[], instrumentId: string, hand = 2): FretPosition[] | null {
  const inst = getInstrument(instrumentId);
  if (!inst.tuning) return null;
  const open = inst.tuning.map(toMidi);
  const maxFret = inst.maxFret ?? 19;
  const cands = pitches.map((p) => candidates(toMidi(p), open, maxFret));
  if (cands.some((c) => c.length === 0) || pitches.length > open.length) return null;
  let best: FretPosition[] | null = null;
  let bestCost = Infinity;
  const pick = (i: number, used: Set<number>, acc: FretPosition[]) => {
    if (i === cands.length) {
      const c = cost(acc, hand);
      if (c < bestCost) {
        bestCost = c;
        best = acc.slice();
      }
      return;
    }
    for (const c of cands[i]) {
      if (used.has(c.string)) continue;
      used.add(c.string);
      acc.push(c);
      pick(i + 1, used, acc);
      acc.pop();
      used.delete(c.string);
    }
  };
  pick(0, new Set(), []);
  return best;
}

/**
 * Positions for every note of a part, following the hand: each choice stays close to the previous
 * fretted position. Tied continuations reuse their first note's frets. null = not playable.
 */
export function assignFrets(part: Part): Map<string, FretPosition[] | null> {
  const out = new Map<string, FretPosition[] | null>();
  let hand = 2;
  let tiedFrom: FretPosition[] | null = null;
  for (const m of part.measures)
    for (const e of m.events) {
      if (e.kind !== 'note') {
        tiedFrom = null;
        continue;
      }
      let pos: FretPosition[] | null;
      if (e.frets && e.frets.length === e.pitches.length) pos = e.frets;
      else if (tiedFrom && tiedFrom.length === e.pitches.length) pos = tiedFrom;
      else pos = bestPositions(e.pitches, part.instrumentId, hand);
      out.set(e.id, pos);
      const fretted = pos?.filter((p) => p.fret > 0) ?? [];
      if (fretted.length) hand = fretted.reduce((a, p) => a + p.fret, 0) / fretted.length;
      tiedFrom = e.tieToNext ? pos : null;
    }
  return out;
}
