import { measureTicks } from './duration';
import { getInstrument, inRange } from './instruments';
import { pitchName, toMidi } from './pitch';
import { Score, eventTicks } from './score';
import { assignFrets } from './tab';

export interface Issue {
  level: 'error' | 'warning';
  message: string;
  partId?: string;
  measureIndex?: number;
  eventId?: string;
}

export function validateScore(s: Score): Issue[] {
  const issues: Issue[] = [];
  const cap = measureTicks(s.timeSig);
  const ids = new Set<string>();
  const counts = new Set(s.parts.map((p) => p.measures.length));
  if (counts.size > 1) issues.push({ level: 'error', message: 'Parts have different measure counts' });
  if (s.keyFifths < -7 || s.keyFifths > 7) issues.push({ level: 'error', message: `Invalid key signature ${s.keyFifths}` });

  const n = s.parts[0]?.measures.length ?? 0;
  for (const c of s.chords ?? [])
    if (c.measureIndex < 0 || c.measureIndex >= n || c.offset < 0 || c.offset >= cap)
      issues.push({ level: 'error', message: `Chord symbol outside the score (m.${c.measureIndex + 1})` });
  for (const m of [...(s.repeatStarts ?? []), ...(s.repeatEnds ?? [])])
    if (m < 0 || m >= n) issues.push({ level: 'error', message: `Repeat barline outside the score (m.${m + 1})` });

  const seen = new Set<number>();
  for (const x of s.sections ?? []) {
    if (x.start < 0 || x.start >= n) issues.push({ level: 'error', message: `Section "${x.name}" starts outside the score (m.${x.start + 1})` });
    if (seen.has(x.start)) issues.push({ level: 'error', message: `Two sections start at m.${x.start + 1}` });
    seen.add(x.start);
  }

  const vs = [...(s.voltas ?? [])].sort((a, b) => a.start - b.start);
  vs.forEach((v, k) => {
    if (v.start < 0 || v.end >= n || v.end < v.start) issues.push({ level: 'error', message: `Ending bracket outside the score (m.${v.start + 1})` });
    if (k > 0 && v.start <= vs[k - 1].end) issues.push({ level: 'error', message: `Ending brackets overlap at m.${v.start + 1}` });
    if (v.number === 1 && !(s.repeatEnds ?? []).some((m) => m >= v.start && m <= v.end))
      issues.push({ level: 'warning', message: `1st ending at m.${v.start + 1} has no end-repeat barline, so the 2nd time never comes`, measureIndex: v.start });
  });

  for (const p of s.parts) {
    let slurOpen = -1;
    p.measures.forEach((m, mi) =>
      m.events.forEach((e) => {
        if (e.kind !== 'note') return;
        if (e.slurStop) {
          if (slurOpen < 0) issues.push({ level: 'warning', message: `${p.name} m.${mi + 1}: slur end without a start`, partId: p.id, measureIndex: mi, eventId: e.id });
          slurOpen = -1;
        }
        if (e.slurStart) slurOpen = mi;
      }),
    );
    if (slurOpen >= 0) issues.push({ level: 'warning', message: `${p.name} m.${slurOpen + 1}: slur is never closed`, partId: p.id, measureIndex: slurOpen });
  }

  for (const p of s.parts) {
    const inst = getInstrument(p.instrumentId);
    if (p.tab) {
      const frets = assignFrets(p);
      for (const [id, pos] of frets)
        if (!pos) {
          const mi = p.measures.findIndex((m) => m.events.some((e) => e.id === id));
          issues.push({ level: 'warning', message: `${p.name} m.${mi + 1}: no playable fingering for TAB (chord too wide or out of range)`, partId: p.id, measureIndex: mi, eventId: id });
        }
    }
    p.measures.forEach((m, mi) => {
      const sum = m.events.reduce((a, e) => a + eventTicks(e, s.timeSig), 0);
      if (sum !== cap)
        issues.push({ level: 'error', message: `${p.name} m.${mi + 1}: ${sum} ticks, expected ${cap}`, partId: p.id, measureIndex: mi });
      m.events.forEach((e, ei) => {
        for (const id of [e.id]) {
          if (ids.has(id)) issues.push({ level: 'error', message: `Duplicate id ${id}`, eventId: id });
          ids.add(id);
        }
        if (e.kind !== 'note') return;
        if (e.pitches.length === 0) issues.push({ level: 'error', message: `${p.name} m.${mi + 1}: note without pitch`, eventId: e.id });
        for (const pt of e.pitches)
          if (!inRange(p.instrumentId, pt))
            issues.push({
              level: 'warning',
              message: `${p.name} m.${mi + 1}: ${pitchName(pt)} is outside the ${inst.name.toLowerCase()} range (${pitchName(inst.range.low)}–${pitchName(inst.range.high)})`,
              partId: p.id,
              measureIndex: mi,
              eventId: e.id,
            });
        if (e.tieToNext) {
          const next = m.events[ei + 1] ?? p.measures[mi + 1]?.events[0];
          const ok = next?.kind === 'note' && e.pitches.some((a) => next.pitches.some((b) => toMidi(a) === toMidi(b)));
          if (!ok) issues.push({ level: 'warning', message: `${p.name} m.${mi + 1}: tie leads nowhere`, eventId: e.id });
        }
      });
    });
  }
  return issues;
}
