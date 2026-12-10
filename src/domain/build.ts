/**
 * Build notated measures from absolutely timed notes: splits at barlines and beats, ties the pieces,
 * fills gaps with beat-aware rests. Used by MIDI import and the arranger.
 */
import { TimeSignature, measureTicks, splitDurations } from './duration';
import { Pitch } from './pitch';
import { Dynamic, FretPosition, Measure, MusicEvent, NoteEvent, fillRests, newId } from './score';

export interface TimedPitches {
  /** Absolute start in ticks */
  start: number;
  length: number;
  pitches: Pitch[];
  dynamic?: Dynamic;
  frets?: FretPosition[];
}

/** Notes must not overlap (one voice). Overlaps are truncated to the next start. */
export function measuresFromTimed(input: TimedPitches[], measureCount: number, ts: TimeSignature): Measure[] {
  const mt = measureTicks(ts);
  const notes = [...input].sort((a, b) => a.start - b.start);
  const perMeasure: { offset: number; length: number; note: Omit<NoteEvent, 'id' | 'duration'> }[][] = Array.from({ length: measureCount }, () => []);
  notes.forEach((n, i) => {
    const nextStart = notes[i + 1]?.start ?? Infinity;
    const end = Math.min(n.start + n.length, nextStart, measureCount * mt);
    let t = n.start;
    let first = true;
    while (t < end) {
      const mi = Math.floor(t / mt);
      const chunkEnd = Math.min(end, (mi + 1) * mt);
      const note: Omit<NoteEvent, 'id' | 'duration'> = { kind: 'note', pitches: n.pitches.map((p) => ({ ...p })), tieToNext: chunkEnd < end };
      if (first && n.dynamic) note.dynamic = n.dynamic;
      if (n.frets) note.frets = n.frets.map((f) => ({ ...f }));
      perMeasure[mi].push({ offset: t - mi * mt, length: chunkEnd - t, note });
      first = false;
      t = chunkEnd;
    }
  });
  return perMeasure.map((items) => {
    const events: MusicEvent[] = [];
    let pos = 0;
    for (const it of items) {
      if (it.offset > pos) events.push(...fillRests(pos, it.offset - pos, ts));
      const durs = splitDurations(it.offset, it.length, ts);
      durs.forEach((d, k) => {
        const last = k === durs.length - 1;
        const ev: NoteEvent = { ...it.note, id: newId('n'), duration: d, pitches: it.note.pitches.map((p) => ({ ...p })) };
        ev.tieToNext = last ? !!it.note.tieToNext : true;
        if (!ev.tieToNext) delete ev.tieToNext;
        if (k > 0) delete ev.dynamic;
        events.push(ev);
      });
      pos = it.offset + it.length;
    }
    if (pos < mt) events.push(...fillRests(pos, mt - pos, ts));
    return { id: newId('m'), events };
  });
}
