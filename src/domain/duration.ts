/** Ticks per quarter note. Every value down to a double-dotted 32nd is an integer. */
export const PPQ = 960;

export type DurationType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd';
export const DURATION_TYPES: readonly DurationType[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'];

export interface Duration {
  type: DurationType;
  dots: 0 | 1 | 2;
}

const BASE: Record<DurationType, number> = {
  whole: PPQ * 4,
  half: PPQ * 2,
  quarter: PPQ,
  eighth: PPQ / 2,
  '16th': PPQ / 4,
  '32nd': PPQ / 8,
};

export function dur(type: DurationType, dots: 0 | 1 | 2 = 0): Duration {
  return { type, dots };
}

export function ticks(d: Duration): number {
  const b = BASE[d.type];
  if (d.dots === 0) return b;
  if (d.dots === 1) return b + b / 2;
  return b + b / 2 + b / 4;
}

export interface TimeSignature {
  beats: number;
  beatType: number; // 2, 4, 8, 16
}

export function measureTicks(ts: TimeSignature): number {
  return (ts.beats * PPQ * 4) / ts.beatType;
}

/** True for 6/8, 9/8, 12/8 … (beats grouped in dotted quarters). */
export function isCompound(ts: TimeSignature): boolean {
  return ts.beatType >= 8 && ts.beats % 3 === 0 && ts.beats > 3;
}

/** Length of one beaming/beat group in ticks. */
export function beatGroupTicks(ts: TimeSignature): number {
  if (isCompound(ts)) return (3 * PPQ * 4) / ts.beatType;
  return (PPQ * 4) / ts.beatType;
}

/** Every representable duration, longest first. */
const ALL: Duration[] = DURATION_TYPES.flatMap((t) => [dur(t, 2), dur(t, 1), dur(t, 0)]).sort(
  (a, b) => ticks(b) - ticks(a),
);

export function durationFromTicks(t: number): Duration | null {
  return ALL.find((d) => ticks(d) === t) ?? null;
}

/**
 * Decompose a gap into rest durations, splitting at beat-group boundaries so
 * rests don't hide the beat (e.g. 4/4 after a quarter: quarter + half, not dotted half).
 * `start` is the offset of the gap from the beginning of the measure.
 */
export function restDurations(start: number, length: number, ts: TimeSignature): Duration[] {
  const out: Duration[] = [];
  const total = measureTicks(ts);
  // Whole gap = whole measure: a single whole-measure rest is handled by the caller.
  let pos = start;
  let remaining = length;
  const group = beatGroupTicks(ts);
  while (remaining > 0) {
    // Largest non-dotted value that fits, starts on a multiple of itself (or of the group), and doesn't exceed remaining.
    let chosen: Duration | null = null;
    for (const d of ALL) {
      if (d.dots !== 0 && !isCompound(ts)) continue;
      const t = ticks(d);
      if (t > remaining) continue;
      const aligned =
        t >= group
          ? t % group === 0 && pos % t === 0 && pos + t <= total
          : Math.floor(pos / group) === Math.floor((pos + t - 1) / group) && (pos % group) % t === 0;
      if (aligned) {
        chosen = d;
        break;
      }
    }
    if (!chosen) {
      // Fallback: smallest unit that fits.
      chosen = [...ALL].reverse().find((d) => ticks(d) <= remaining && d.dots === 0)!;
    }
    out.push(chosen);
    pos += ticks(chosen);
    remaining -= ticks(chosen);
  }
  return out;
}

/** Spanish names of the note values */
export const DURATION_NAME: Record<DurationType, string> = { whole: 'redonda', half: 'blanca', quarter: 'negra', eighth: 'corchea', '16th': 'semicorchea', '32nd': 'fusa' };

export function durationLabel(d: Duration): string {
  return `${DURATION_NAME[d.type]}${d.dots ? ' con ' + (d.dots === 2 ? 'doble puntillo' : 'puntillo') : ''}`;
}

/**
 * Split a note of `length` ticks starting at `start` (within one measure) into tied values.
 * Values may be dotted. A value of a beat group or longer must start on a beat group;
 * shorter values never cross a beat-group boundary (they are tied instead, so the beat stays visible).
 */
export function splitDurations(start: number, length: number, ts: TimeSignature): Duration[] {
  const out: Duration[] = [];
  const group = beatGroupTicks(ts);
  let pos = start;
  let remaining = length;
  while (remaining > 0) {
    const d =
      ALL.find((x) => {
        const t = ticks(x);
        if (t > remaining) return false;
        if (t >= group) return pos % group === 0;
        return Math.floor(pos / group) === Math.floor((pos + t - 1) / group);
      }) ?? null;
    if (!d) throw new Error(`Cannot represent ${remaining} ticks`);
    out.push(d);
    pos += ticks(d);
    remaining -= ticks(d);
  }
  return out;
}
