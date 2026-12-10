import { measureTicks } from './duration';
import { getInstrument, inRange } from './instruments';
import { toMidi } from './pitch';
import { notaOct } from './chords';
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
  if (counts.size > 1) issues.push({ level: 'error', message: 'Las partes tienen distinta cantidad de compases' });
  if (s.keyFifths < -7 || s.keyFifths > 7) issues.push({ level: 'error', message: `Armadura inválida ${s.keyFifths}` });

  const n = s.parts[0]?.measures.length ?? 0;
  for (const c of s.chords ?? [])
    if (c.measureIndex < 0 || c.measureIndex >= n || c.offset < 0 || c.offset >= cap)
      issues.push({ level: 'error', message: `Cifrado fuera de la partitura (c.${c.measureIndex + 1})` });
  for (const m of [...(s.repeatStarts ?? []), ...(s.repeatEnds ?? [])])
    if (m < 0 || m >= n) issues.push({ level: 'error', message: `Barra de repetición fuera de la partitura (c.${m + 1})` });

  const seen = new Set<number>();
  for (const x of s.sections ?? []) {
    if (x.start < 0 || x.start >= n) issues.push({ level: 'error', message: `La sección "${x.name}" empieza fuera de la partitura (c.${x.start + 1})` });
    if (seen.has(x.start)) issues.push({ level: 'error', message: `Dos secciones empiezan en el c.${x.start + 1}` });
    seen.add(x.start);
  }

  const vs = [...(s.voltas ?? [])].sort((a, b) => a.start - b.start);
  vs.forEach((v, k) => {
    if (v.start < 0 || v.end >= n || v.end < v.start) issues.push({ level: 'error', message: `Casilla fuera de la partitura (c.${v.start + 1})` });
    if (k > 0 && v.start <= vs[k - 1].end) issues.push({ level: 'error', message: `Las casillas se superponen en el c.${v.start + 1}` });
    if (v.number === 1 && !(s.repeatEnds ?? []).some((m) => m >= v.start && m <= v.end))
      issues.push({ level: 'warning', message: `La casilla 1 del c.${v.start + 1} no tiene barra de repetición, así que la segunda vez nunca llega`, measureIndex: v.start });
  });

  for (const p of s.parts) {
    let slurOpen = -1;
    p.measures.forEach((m, mi) =>
      m.events.forEach((e) => {
        if (e.kind !== 'note') return;
        if (e.slurStop) {
          if (slurOpen < 0) issues.push({ level: 'warning', message: `${p.name} c.${mi + 1}: ligadura que termina sin empezar`, partId: p.id, measureIndex: mi, eventId: e.id });
          slurOpen = -1;
        }
        if (e.slurStart) slurOpen = mi;
      }),
    );
    if (slurOpen >= 0) issues.push({ level: 'warning', message: `${p.name} c.${slurOpen + 1}: ligadura que nunca se cierra`, partId: p.id, measureIndex: slurOpen });
  }

  for (const p of s.parts) {
    const inst = getInstrument(p.instrumentId);
    if (p.tab) {
      const frets = assignFrets(p);
      for (const [id, pos] of frets)
        if (!pos) {
          const mi = p.measures.findIndex((m) => m.events.some((e) => e.id === id));
          issues.push({ level: 'warning', message: `${p.name} c.${mi + 1}: no hay digitación posible para la tablatura (acorde muy abierto o fuera de registro)`, partId: p.id, measureIndex: mi, eventId: id });
        }
    }
    p.measures.forEach((m, mi) => {
      const sum = m.events.reduce((a, e) => a + eventTicks(e, s.timeSig), 0);
      if (sum !== cap)
        issues.push({ level: 'error', message: `${p.name} m.${mi + 1}: ${sum} ticks, expected ${cap}`, partId: p.id, measureIndex: mi });
      m.events.forEach((e, ei) => {
        for (const id of [e.id]) {
          if (ids.has(id)) issues.push({ level: 'error', message: `Id duplicado ${id}`, eventId: id });
          ids.add(id);
        }
        if (e.kind !== 'note') return;
        if (e.pitches.length === 0) issues.push({ level: 'error', message: `${p.name} c.${mi + 1}: nota sin altura`, eventId: e.id });
        for (const pt of e.pitches)
          if (!inRange(p.instrumentId, pt))
            issues.push({
              level: 'warning',
              message: `${p.name} c.${mi + 1}: ${notaOct(pt)} está fuera del registro de ${inst.name.toLowerCase()} (${notaOct(inst.range.low)}–${notaOct(inst.range.high)})`,
              partId: p.id,
              measureIndex: mi,
              eventId: e.id,
            });
        if (e.tieToNext) {
          const next = m.events[ei + 1] ?? p.measures[mi + 1]?.events[0];
          const ok = next?.kind === 'note' && e.pitches.some((a) => next.pitches.some((b) => toMidi(a) === toMidi(b)));
          if (!ok) issues.push({ level: 'warning', message: `${p.name} c.${mi + 1}: ligadura de prolongación que no lleva a ninguna nota`, eventId: e.id });
        }
      });
    });
  }
  return issues;
}
