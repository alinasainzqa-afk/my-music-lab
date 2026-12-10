/** The single source of timed notes for playback AND MIDI export (TD-005). */
import { PPQ, measureTicks } from './duration';
import { toMidi } from './pitch';
import { Dynamic, Score, eventTicks } from './score';

export interface TimedNote {
  partId: string;
  midi: number;
  startTick: number;
  durationTicks: number;
  velocity: number; // 0..1
  /** Id of the event where the (possibly tied) note starts */
  eventId: string;
}

export interface TimedEvent {
  partId: string;
  eventId: string;
  startTick: number;
}

export interface Timeline {
  notes: TimedNote[];
  /** Every event onset (notes and rests), for cursor highlighting */
  events: TimedEvent[];
  totalTicks: number;
  /** Written measure index played at each position (repeats expanded) */
  order: number[];
}

export const DYNAMIC_VELOCITY: Record<Dynamic, number> = { pp: 0.3, p: 0.42, mp: 0.55, mf: 0.68, f: 0.82, ff: 0.95 };
export const DEFAULT_VELOCITY = 0.68;

/**
 * Measure playback order. Standard rule: an end-repeat sends playback back to the most recent
 * start-repeat (or the beginning) once; then playback continues past it.
 */
export function playbackOrder(s: Score): number[] {
  const n = s.parts[0]?.measures.length ?? 0;
  const starts = new Set(s.repeatStarts ?? []);
  const ends = new Set(s.repeatEnds ?? []);
  const voltas = s.voltas ?? [];
  const taken = new Set<number>();
  const order: number[] = [];
  let sectionStart = 0;
  let pass = 1;
  let jumpedFrom = -1;
  for (let i = 0; i < n && order.length < n * 4; i++) {
    const v = voltas.find((x) => i >= x.start && i <= x.end);
    // Leaving a repeated section (past the jump, outside any ending): back to first-time playing.
    if (jumpedFrom >= 0 && i > jumpedFrom && !v) {
      pass = 1;
      jumpedFrom = -1;
      sectionStart = i;
    }
    if (v && v.number !== pass) continue; // the other time's ending
    if (starts.has(i)) sectionStart = i;
    order.push(i);
    if (ends.has(i)) {
      if (!taken.has(i)) {
        taken.add(i);
        jumpedFrom = i;
        pass = 2;
        i = sectionStart - 1;
      } else {
        // After a finished repeat, a later end-repeat without a start goes back to here.
        sectionStart = i + 1;
      }
    }
  }
  return order;
}

export function buildTimeline(s: Score): Timeline {
  const notes: TimedNote[] = [];
  const events: TimedEvent[] = [];
  const mt = measureTicks(s.timeSig);
  const order = playbackOrder(s);
  for (const part of s.parts) {
    let pending = new Map<number, TimedNote>();
    let velocity = DEFAULT_VELOCITY;
    order.forEach((mi, k) => {
      const m = part.measures[mi];
      let t = k * mt;
      for (const e of m.events) {
        const len = eventTicks(e, s.timeSig);
        events.push({ partId: part.id, eventId: e.id, startTick: t });
        if (e.kind === 'note') {
          if (e.dynamic) velocity = DYNAMIC_VELOCITY[e.dynamic];
          const next = new Map<number, TimedNote>();
          for (const p of e.pitches) {
            const midi = toMidi(p);
            const tied = pending.get(midi);
            if (tied && tied.startTick + tied.durationTicks === t) {
              tied.durationTicks += len;
              next.set(midi, tied);
            } else {
              const n: TimedNote = { partId: part.id, midi, startTick: t, durationTicks: len, velocity, eventId: e.id };
              notes.push(n);
              next.set(midi, n);
            }
          }
          pending = e.tieToNext ? next : new Map();
        } else {
          pending = new Map();
        }
        t += len;
      }
    });
  }
  notes.sort((a, b) => a.startTick - b.startTick || a.midi - b.midi);
  events.sort((a, b) => a.startTick - b.startTick);
  return { notes, events, totalTicks: order.length * mt, order };
}

/** First playback position of a written measure (for "play from here"). */
export function playbackStartOf(t: Timeline, measureIndex: number, mt: number): number {
  const k = t.order.indexOf(measureIndex);
  return (k < 0 ? 0 : k) * mt;
}

export function ticksToSeconds(t: number, bpm: number): number {
  return (t / PPQ) * (60 / bpm);
}
