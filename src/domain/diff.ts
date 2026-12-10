/**
 * Musical diff between two versions of a score. Compares content (not ids), measure by measure
 * and onset by onset, so "what changed" reads like a musician would say it.
 */
import { chordName } from './chords';
import { PPQ, TimeSignature, durationLabel } from './duration';
import { notaOct } from './chords';
import { MusicEvent, Part, Score, keyName, onsets } from './score';

export interface MeasureChange {
  measureIndex: number;
  /** Part name, or "Chord symbols" / "Repeats" */
  where: string;
  kind: 'changed' | 'added' | 'removed';
  details: string[];
}

export interface PartMatch {
  name: string;
  a?: Part;
  b?: Part;
}

export interface ScoreDiff {
  /** Title, key, meter, tempo */
  global: string[];
  parts: PartMatch[];
  measures: MeasureChange[];
  /** Measure indexes with any change */
  changedMeasures: number[];
  /** Event ids that differ, to colour in each rendering */
  aEvents: Set<string>;
  bEvents: Set<string>;
  identical: boolean;
}

function describe(e: MusicEvent): string {
  if (e.kind === 'rest') return 'rest';
  const p = e.pitches.map(notaOct).join('+');
  const extra = [e.dynamic, ...(e.articulations ?? [])].filter(Boolean);
  const slur = `${e.slurStart ? ' ligadura→' : ''}${e.slurStop ? ' →ligadura' : ''}`;
  return `${p} ${durationLabel(e.duration)}${e.tieToNext ? ' (ligada)' : ''}${slur}${extra.length ? ` [${extra.join(', ')}]` : ''}`;
}

const beatLabel = (t: number, ts: TimeSignature) => {
  const beat = 1 + t / ((PPQ * 4) / ts.beatType);
  return `tiempo ${Number.isInteger(beat) ? beat : beat.toFixed(2).replace(/0$/, '')}`;
};

/** Parts are matched by id (versions of one project keep ids), then by instrument and name. */
export function matchParts(a: Score, b: Score): PartMatch[] {
  const out: PartMatch[] = [];
  const usedB = new Set<string>();
  for (const pa of a.parts) {
    const pb =
      b.parts.find((x) => x.id === pa.id && !usedB.has(x.id)) ??
      b.parts.find((x) => !usedB.has(x.id) && x.instrumentId === pa.instrumentId && x.name === pa.name) ??
      b.parts.find((x) => !usedB.has(x.id) && x.instrumentId === pa.instrumentId && !a.parts.some((y) => y.id === x.id));
    if (pb) usedB.add(pb.id);
    out.push({ name: pb?.name ?? pa.name, a: pa, b: pb });
  }
  for (const pb of b.parts) if (!usedB.has(pb.id)) out.push({ name: pb.name, b: pb });
  return out;
}

export function diffScores(a: Score, b: Score): ScoreDiff {
  const global: string[] = [];
  if (a.title !== b.title) global.push(`Título: “${a.title}” → “${b.title}”`);
  if (a.keyFifths !== b.keyFifths || a.mode !== b.mode) global.push(`Tonalidad: ${keyName(a.keyFifths, a.mode)} → ${keyName(b.keyFifths, b.mode)}`);
  if (a.timeSig.beats !== b.timeSig.beats || a.timeSig.beatType !== b.timeSig.beatType)
    global.push(`Compás: ${a.timeSig.beats}/${a.timeSig.beatType} → ${b.timeSig.beats}/${b.timeSig.beatType}`);
  if (a.tempoBpm !== b.tempoBpm) global.push(`Tempo: ♩=${a.tempoBpm} → ♩=${b.tempoBpm}`);

  const parts = matchParts(a, b);
  const measures: MeasureChange[] = [];
  const aEvents = new Set<string>();
  const bEvents = new Set<string>();
  const count = Math.max(a.parts[0]?.measures.length ?? 0, b.parts[0]?.measures.length ?? 0);
  const la = a.parts[0]?.measures.length ?? 0;
  const lb = b.parts[0]?.measures.length ?? 0;
  if (la !== lb) global.push(`Largo: ${la} → ${lb} compases`);

  for (const pm of parts) {
    if (!pm.a || !pm.b) {
      const p = (pm.a ?? pm.b)!;
      global.push(`Parte ${pm.a ? 'quitada' : 'agregada'}: ${p.name}`);
      for (const m of p.measures) for (const e of m.events) if (e.kind === 'note') (pm.a ? aEvents : bEvents).add(e.id);
      continue;
    }
    if (pm.a.name !== pm.b.name) global.push(`Parte renombrada: ${pm.a.name} → ${pm.b.name}`);
    if (pm.a.instrumentId !== pm.b.instrumentId) global.push(`${pm.b.name}: cambió el instrumento`);
    for (let mi = 0; mi < count; mi++) {
      const ma = pm.a.measures[mi];
      const mb = pm.b.measures[mi];
      if (!ma || !mb) {
        const m = (ma ?? mb)!;
        if (m.events.some((e) => e.kind === 'note')) {
          measures.push({ measureIndex: mi, where: pm.name, kind: ma ? 'removed' : 'added', details: [] });
          for (const e of m.events) (ma ? aEvents : bEvents).add(e.id);
        }
        continue;
      }
      const ea = new Map(onsets(ma, a.timeSig).map((t, i) => [t, ma.events[i]]));
      const eb = new Map(onsets(mb, b.timeSig).map((t, i) => [t, mb.events[i]]));
      const times = [...new Set([...ea.keys(), ...eb.keys()])].sort((x, y) => x - y);
      const details: string[] = [];
      for (const t of times) {
        const x = ea.get(t);
        const y = eb.get(t);
        const dx = x ? describe(x) : null;
        const dy = y ? describe(y) : null;
        if (dx === dy) continue;
        if (x) aEvents.add(x.id);
        if (y) bEvents.add(y.id);
        if (!x) details.push(`${beatLabel(t, b.timeSig)}: ahora ${dy}`);
        else if (!y) details.push(`${beatLabel(t, a.timeSig)}: ya no está ${dx}`);
        else details.push(`${beatLabel(t, b.timeSig)}: ${dx} → ${dy}`);
      }
      if (details.length) measures.push({ measureIndex: mi, where: pm.name, kind: 'changed', details });
    }
  }

  // Chord symbols, per measure
  const chordsIn = (s: Score, mi: number) =>
    (s.chords ?? []).filter((c) => c.measureIndex === mi).map((c) => `${chordName(c)}@${beatLabel(c.offset, s.timeSig)}`).join(', ');
  for (let mi = 0; mi < count; mi++) {
    const ca = chordsIn(a, mi);
    const cb = chordsIn(b, mi);
    if (ca !== cb) measures.push({ measureIndex: mi, where: 'Cifrado', kind: 'changed', details: [`${ca.replace(/@/g, ' ') || 'nada'} → ${cb.replace(/@/g, ' ') || 'nada'}`] });
    const marks = (s: Score) =>
      `${s.repeatStarts?.includes(mi) ? '𝄆' : ''}${s.repeatEnds?.includes(mi) ? '𝄇' : ''}${(s.voltas ?? []).filter((v) => mi >= v.start && mi <= v.end).map((v) => ` casilla ${v.number}`).join('')}`.trim();
    const ra = marks(a);
    const rb = marks(b);
    if (ra !== rb) measures.push({ measureIndex: mi, where: 'Repeticiones', kind: 'changed', details: [`${ra || 'nada'} → ${rb || 'nada'}`] });
  }

  measures.sort((x, y) => x.measureIndex - y.measureIndex);
  const changedMeasures = [...new Set(measures.map((m) => m.measureIndex))];
  return { global, parts, measures, changedMeasures, aEvents, bEvents, identical: !global.length && !measures.length };
}
