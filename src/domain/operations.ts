/**
 * Pure editing operations: Score in → Score out. Never mutate inputs.
 * Measures stay full: every write consumes time at the cursor and refills leftovers with rests.
 */
import type { Section } from './score';
import { Duration, measureTicks, splitDurations, ticks } from './duration';
import { ChordSymbol } from './chords';
import { getInstrument } from './instruments';
import { Pitch, fromMidi, toMidi, samePitch } from './pitch';
import {
  Articulation,
  Dynamic,
  Measure,
  MusicEvent,
  NoteEvent,
  Part,
  Score,
  createPart,
  emptyMeasure,
  eventTicks,
  fillRests,
  measureRest,
  newId,
  onsets,
} from './score';

export interface Cursor {
  partId: string;
  measureIndex: number;
  eventIndex: number;
}

export class EditError extends Error {}

export type EditResult = { score: Score; cursor: Cursor };

function partIndex(s: Score, partId: string): number {
  const i = s.parts.findIndex((p) => p.id === partId);
  if (i < 0) throw new EditError(`No existe la parte ${partId}`);
  return i;
}

function replaceMeasure(s: Score, pi: number, mi: number, m: Measure): Score {
  const parts = s.parts.slice();
  const measures = parts[pi].measures.slice();
  measures[mi] = m;
  parts[pi] = { ...parts[pi], measures };
  return { ...s, parts };
}

export function getEvent(s: Score, c: Cursor): MusicEvent | undefined {
  const p = s.parts.find((x) => x.id === c.partId);
  return p?.measures[c.measureIndex]?.events[c.eventIndex];
}

/** If all events are rests, collapse to a single measure rest. */
function normalize(m: Measure): Measure {
  if (m.events.length > 1 && m.events.every((e) => e.kind === 'rest')) {
    return { ...m, events: [measureRest()] };
  }
  return m;
}

/** Cursor that points after the event at `c`, extending the score by one measure if needed. */
function advance(s: Score, c: Cursor): EditResult {
  const pi = partIndex(s, c.partId);
  const m = s.parts[pi].measures[c.measureIndex];
  if (c.eventIndex + 1 < m.events.length) return { score: s, cursor: { ...c, eventIndex: c.eventIndex + 1 } };
  let score = s;
  if (c.measureIndex + 1 >= s.parts[pi].measures.length) score = addMeasures(s, 1);
  return { score, cursor: { partId: c.partId, measureIndex: c.measureIndex + 1, eventIndex: 0 } };
}

/**
 * Write `ev` at the cursor (overwrite model). Returns the cursor after the new event.
 * Throws EditError if it doesn't fit in the remaining measure time.
 */
export function writeEvent(s: Score, c: Cursor, ev: MusicEvent): EditResult {
  const pi = partIndex(s, c.partId);
  const m = s.parts[pi].measures[c.measureIndex];
  if (!m) throw new EditError('El cursor está fuera de la partitura');
  const ts = s.timeSig;
  const total = measureTicks(ts);
  const starts = onsets(m, ts);
  const idx = Math.min(c.eventIndex, m.events.length - 1);
  const start = starts[idx];
  const len = eventTicks(ev, ts);
  if (start + len > total) {
    throw new EditError(
      `Esa figura no entra: quedan ${(total - start) / 960} tiempos (negras) en el compás ${c.measureIndex + 1}.`,
    );
  }
  let j = idx;
  let end = start;
  while (end < start + len) {
    end += eventTicks(m.events[j], ts);
    j++;
  }
  const events = [...m.events.slice(0, idx), ev, ...fillRests(start + len, end - (start + len), ts), ...m.events.slice(j)];
  const score = replaceMeasure(s, pi, c.measureIndex, { ...m, events });
  return advance(score, { ...c, eventIndex: idx });
}

export function writeNote(s: Score, c: Cursor, pitches: Pitch[], duration: Duration): EditResult {
  const note: NoteEvent = { kind: 'note', id: newId('n'), pitches: sortPitches(pitches), duration };
  return writeEvent(s, c, note);
}

export function writeRest(s: Score, c: Cursor, duration: Duration): EditResult {
  return writeEvent(s, c, { kind: 'rest', id: newId('r'), duration });
}

function sortPitches(ps: Pitch[]): Pitch[] {
  const out: Pitch[] = [];
  for (const p of ps) if (!out.some((q) => samePitch(p, q))) out.push(p);
  return out.sort((a, b) => toMidi(a) - toMidi(b));
}

function updateEvent(s: Score, c: Cursor, fn: (e: MusicEvent) => MusicEvent): Score {
  const pi = partIndex(s, c.partId);
  const m = s.parts[pi].measures[c.measureIndex];
  const e = m?.events[c.eventIndex];
  if (!e) throw new EditError('No hay nada seleccionado');
  const events = m.events.slice();
  events[c.eventIndex] = fn(e);
  return replaceMeasure(s, pi, c.measureIndex, { ...m, events });
}

function requireNote(e: MusicEvent): NoteEvent {
  if (e.kind !== 'note') throw new EditError('Primero seleccioná una nota');
  return e;
}

export function addChordPitch(s: Score, c: Cursor, p: Pitch): Score {
  return updateEvent(s, c, (e) => {
    const n = requireNote(e);
    return { ...n, pitches: sortPitches([...n.pitches, p]) };
  });
}

/** Shift every pitch of the selected note chromatically, respelling in the key. */
export function shiftSemitones(s: Score, c: Cursor, semitones: number): Score {
  return updateEvent(s, c, (e) => {
    const n = requireNote(e);
    return { ...n, pitches: sortPitches(n.pitches.map((p) => fromMidi(toMidi(p) + semitones, s.keyFifths))) };
  });
}

/** Set an explicit alteration (♭ ♮ ♯) on every pitch of the selected note, keeping the letter. */
export function setAlter(s: Score, c: Cursor, alter: number): Score {
  return updateEvent(s, c, (e) => {
    const n = requireNote(e);
    return { ...n, pitches: sortPitches(n.pitches.map((p) => ({ ...p, alter }))) };
  });
}

export function shiftOctave(s: Score, c: Cursor, octaves: number): Score {
  return updateEvent(s, c, (e) => {
    const n = requireNote(e);
    return { ...n, pitches: n.pitches.map((p) => ({ ...p, octave: p.octave + octaves })) };
  });
}

/** Replace the selected event by a rest of the same value. */
export function deleteEvent(s: Score, c: Cursor): Score {
  const pi = partIndex(s, c.partId);
  const m = s.parts[pi].measures[c.measureIndex];
  const e = m?.events[c.eventIndex];
  if (!e || e.kind === 'rest') return s;
  const events = m.events.slice();
  events[c.eventIndex] = { kind: 'rest', id: newId('r'), duration: e.duration };
  // Remove a dangling tie from the previous note.
  let out = replaceMeasure(s, pi, c.measureIndex, normalize({ ...m, events }));
  const prev = previousCursor(out, c);
  if (prev) {
    const pe = getEvent(out, prev);
    if (pe?.kind === 'note' && pe.tieToNext) out = updateEvent(out, prev, (x) => ({ ...(x as NoteEvent), tieToNext: false }));
  }
  return out;
}

/** Change the value of the selected event, keeping its pitches. */
export function changeDuration(s: Score, c: Cursor, d: Duration): EditResult {
  const e = getEvent(s, c);
  if (!e) throw new EditError('No hay nada seleccionado');
  if (e.kind === 'note') {
    const r = writeEvent(s, c, { ...e, duration: d, tieToNext: false });
    return { score: r.score, cursor: { ...c } };
  }
  const r = writeEvent(s, c, { kind: 'rest', id: newId('r'), duration: d });
  return { score: r.score, cursor: { ...c } };
}

export function toggleArticulation(s: Score, c: Cursor, a: Articulation): Score {
  return updateEvent(s, c, (e) => {
    const n = requireNote(e);
    const set = new Set(n.articulations ?? []);
    if (set.has(a)) set.delete(a);
    else set.add(a);
    return { ...n, articulations: [...set] };
  });
}

export function previousCursor(s: Score, c: Cursor): Cursor | null {
  if (c.eventIndex > 0) return { ...c, eventIndex: c.eventIndex - 1 };
  if (c.measureIndex === 0) return null;
  const p = s.parts[partIndex(s, c.partId)];
  const pm = p.measures[c.measureIndex - 1];
  return { partId: c.partId, measureIndex: c.measureIndex - 1, eventIndex: pm.events.length - 1 };
}

export function nextCursor(s: Score, c: Cursor): Cursor | null {
  const p = s.parts[partIndex(s, c.partId)];
  if (c.eventIndex + 1 < p.measures[c.measureIndex].events.length) return { ...c, eventIndex: c.eventIndex + 1 };
  if (c.measureIndex + 1 >= p.measures.length) return null;
  return { partId: c.partId, measureIndex: c.measureIndex + 1, eventIndex: 0 };
}

/**
 * Tie the selected note to a new note of the same pitches written at the next position.
 * Works across barlines.
 */
export function tieForward(s: Score, c: Cursor, d: Duration): EditResult {
  const e = getEvent(s, c);
  if (!e || e.kind !== 'note') throw new EditError('Seleccioná la nota desde la que sale la ligadura');
  const next = advance(s, c);
  const r = writeNote(next.score, next.cursor, e.pitches, d);
  const score = updateEvent(r.score, c, (x) => ({ ...(x as NoteEvent), tieToNext: true }));
  return { score, cursor: r.cursor };
}

export function addMeasures(s: Score, n: number): Score {
  return {
    ...s,
    parts: s.parts.map((p) => ({ ...p, measures: [...p.measures, ...Array.from({ length: n }, emptyMeasure)] })),
  };
}

export function removeLastMeasure(s: Score): Score {
  const n = s.parts[0]?.measures.length ?? 0;
  if (n <= 1) throw new EditError('Una partitura necesita al menos un compás');
  return trimMarks({ ...s, parts: s.parts.map((p) => ({ ...p, measures: p.measures.slice(0, -1) })) }, n - 1);
}

/** Drop chord symbols and repeat marks that point past the last measure. */
function trimMarks(s: Score, count: number): Score {
  const out = { ...s };
  if (s.chords) out.chords = s.chords.filter((c) => c.measureIndex < count);
  if (s.repeatStarts) out.repeatStarts = s.repeatStarts.filter((m) => m < count);
  if (s.repeatEnds) out.repeatEnds = s.repeatEnds.filter((m) => m < count);
  if (s.voltas) out.voltas = s.voltas.filter((v) => v.start < count).map((v) => ({ ...v, end: Math.min(v.end, count - 1) }));
  if (s.sections) out.sections = s.sections.filter((x) => x.start < count);
  return out;
}

// ---------------- Song form (Phase 5) ----------------

/** Sections sorted by start, each with its end (exclusive) */
export function sectionRanges(s: Score): (Section & { end: number })[] {
  const n = s.parts[0]?.measures.length ?? 0;
  const xs = [...(s.sections ?? [])].sort((a, b) => a.start - b.start);
  return xs.map((x, i) => ({ ...x, end: xs[i + 1]?.start ?? n }));
}

/** Set, rename or remove (name null) the section starting at a measure. */
export function setSection(s: Score, start: number, name: string | null, note?: string): Score {
  const n = s.parts[0]?.measures.length ?? 0;
  if (start < 0 || start >= n) throw new EditError('Ese compás está fuera de la partitura');
  const rest = (s.sections ?? []).filter((x) => x.start !== start);
  if (name === null || !name.trim()) return { ...s, sections: rest };
  const old = (s.sections ?? []).find((x) => x.start === start);
  const sec: Section = { id: old?.id ?? newId('sec'), name: name.trim(), start };
  const nt = note ?? old?.note;
  if (nt) sec.note = nt;
  return { ...s, sections: [...rest, sec].sort((a, b) => a.start - b.start) };
}

/** Shift every measure-indexed mark at or after `from` by `delta` measures. */
function shiftMarks(s: Score, from: number, delta: number): Score {
  const sh = (m: number) => (m >= from ? m + delta : m);
  const out: Score = { ...s };
  if (s.chords) out.chords = s.chords.map((c) => ({ ...c, measureIndex: sh(c.measureIndex) }));
  if (s.repeatStarts) out.repeatStarts = s.repeatStarts.map(sh);
  if (s.repeatEnds) out.repeatEnds = s.repeatEnds.map(sh);
  if (s.voltas) out.voltas = s.voltas.map((v) => ({ ...v, start: sh(v.start), end: v.end >= from ? v.end + delta : v.end }));
  if (s.sections) out.sections = s.sections.map((x) => ({ ...x, start: sh(x.start) }));
  return out;
}

/** Insert empty measures before `at` (at = measure count appends). Marks after the insertion point move with their music. */
export function insertMeasures(s: Score, at: number, count: number): Score {
  const n = s.parts[0]?.measures.length ?? 0;
  if (at < 0 || at > n || count < 1) throw new EditError('No se puede insertar ahí');
  const shifted = shiftMarks(s, at, count);
  return { ...shifted, parts: shifted.parts.map((p) => ({ ...p, measures: [...p.measures.slice(0, at), ...Array.from({ length: count }, emptyMeasure), ...p.measures.slice(at)] })) };
}

/** Delete measures [from, to). Marks inside are removed; later ones move back. */
export function deleteMeasures(s: Score, from: number, to: number): Score {
  const n = s.parts[0]?.measures.length ?? 0;
  if (from < 0 || to > n || to <= from) throw new EditError('No hay nada para borrar');
  if (to - from >= n) throw new EditError('Una partitura necesita al menos un compás');
  const k = to - from;
  const inside = (m: number) => m >= from && m < to;
  const back = (m: number) => (m >= to ? m - k : m);
  const out: Score = { ...s, parts: s.parts.map((p) => ({ ...p, measures: [...p.measures.slice(0, from), ...p.measures.slice(to)] })) };
  if (s.chords) out.chords = s.chords.filter((c) => !inside(c.measureIndex)).map((c) => ({ ...c, measureIndex: back(c.measureIndex) }));
  if (s.repeatStarts) out.repeatStarts = s.repeatStarts.filter((m) => !inside(m)).map(back);
  if (s.repeatEnds) out.repeatEnds = s.repeatEnds.filter((m) => !inside(m)).map(back);
  if (s.voltas) out.voltas = s.voltas.filter((v) => !(inside(v.start) || inside(v.end))).map((v) => ({ ...v, start: back(v.start), end: back(v.end) }));
  if (s.sections) out.sections = s.sections.filter((x) => !inside(x.start)).map((x) => ({ ...x, start: back(x.start) }));
  return out;
}

/** Copy measures [from, to) (all parts, chord symbols) and insert the copy at `at`. Event ids are new. */
export function copyMeasures(s: Score, from: number, to: number, at: number): Score {
  const k = to - from;
  const base = insertMeasures(s, at, k);
  const parts = base.parts.map((p, pi) => ({
    ...p,
    measures: p.measures.map((m, mi) => {
      if (mi < at || mi >= at + k) return m;
      const orig = s.parts[pi].measures[from + (mi - at)];
      return { id: newId('m'), events: orig.events.map((e) => ({ ...structuredClone(e), id: newId(e.kind === 'note' ? 'n' : 'r') })) };
    }),
  }));
  const chords = [
    ...(base.chords ?? []),
    ...(s.chords ?? []).filter((c) => c.measureIndex >= from && c.measureIndex < to).map((c) => ({ ...c, id: newId('h'), measureIndex: at + (c.measureIndex - from) })),
  ];
  return { ...base, parts, ...(chords.length ? { chords } : {}) };
}

/** Duplicate a section right after itself ("play the chorus twice"); the copy gets a primed name (A → A′). */
export function duplicateSection(s: Score, sectionId: string): Score {
  const r = sectionRanges(s).find((x) => x.id === sectionId);
  if (!r) throw new EditError('No se encontró la sección');
  const out = copyMeasures(s, r.start, r.end, r.end);
  const name = r.name + '′';
  return { ...out, sections: [...(out.sections ?? []), { id: newId('sec'), name, start: r.end }].sort((a, b) => a.start - b.start) };
}

/** Remove a section and its measures. */
export function deleteSection(s: Score, sectionId: string): Score {
  const r = sectionRanges(s).find((x) => x.id === sectionId);
  if (!r) throw new EditError('No se encontró la sección');
  return deleteMeasures(s, r.start, r.end);
}

/**
 * Reorder measures: `order[newIndex] = oldIndex` (a permutation). Chord symbols, repeats, sections and endings
 * travel with their measures; an ending bracket that would no longer be contiguous is dropped.
 */
export function reorderMeasures(s: Score, order: number[]): Score {
  const n = s.parts[0]?.measures.length ?? 0;
  if (order.length !== n || new Set(order).size !== n) throw new EditError('No es un reordenamiento de los compases');
  const to = new Map(order.map((old, i) => [old, i]));
  const m = (old: number) => to.get(old)!;
  const out: Score = { ...s, parts: s.parts.map((p) => ({ ...p, measures: order.map((old) => p.measures[old]) })) };
  if (s.chords) out.chords = s.chords.map((c) => ({ ...c, measureIndex: m(c.measureIndex) }));
  if (s.repeatStarts) out.repeatStarts = s.repeatStarts.map(m).sort((a, b) => a - b);
  if (s.repeatEnds) out.repeatEnds = s.repeatEnds.map(m).sort((a, b) => a - b);
  if (s.voltas) out.voltas = s.voltas.map((v) => ({ ...v, start: m(v.start), end: m(v.end) })).filter((v, i) => v.end - v.start === s.voltas![i].end - s.voltas![i].start);
  if (s.sections) out.sections = s.sections.map((x) => ({ ...x, start: m(x.start) })).sort((a, b) => a.start - b.start);
  return out;
}

/** Move a section (with its music and marks) before another section, or to the end (beforeId null). */
export function moveSection(s: Score, sectionId: string, beforeId: string | null): Score {
  const rs = sectionRanges(s);
  const r = rs.find((x) => x.id === sectionId);
  if (!r) throw new EditError('No se encontró la sección');
  const n = s.parts[0]?.measures.length ?? 0;
  const target = beforeId === null ? n : rs.find((x) => x.id === beforeId)?.start;
  if (target === undefined) throw new EditError('No se encontró la sección de destino');
  if (target >= r.start && target <= r.end) return s;
  const all = Array.from({ length: n }, (_, i) => i);
  const block = all.slice(r.start, r.end);
  const rest = all.filter((i) => i < r.start || i >= r.end);
  const at = rest.indexOf(target === n ? -1 : target);
  const order = at < 0 ? [...rest, ...block] : [...rest.slice(0, at), ...block, ...rest.slice(at)];
  return reorderMeasures(s, order);
}

export function addPart(s: Score, instrumentId: string): Score {
  const inst = getInstrument(instrumentId);
  const count = s.parts[0]?.measures.length ?? 8;
  const same = s.parts.filter((p) => p.instrumentId === instrumentId).length;
  const name = same ? `${inst.name} ${same + 1}` : inst.name;
  return { ...s, parts: [...s.parts, createPart(instrumentId, name, count)] };
}

export function removePart(s: Score, partId: string): Score {
  return { ...s, parts: s.parts.filter((p) => p.id !== partId) };
}

export function updatePart(s: Score, partId: string, patch: Partial<Pick<Part, 'name' | 'volume' | 'pan' | 'muted' | 'solo' | 'tab'>>): Score {
  return { ...s, parts: s.parts.map((p) => (p.id === partId ? { ...p, ...patch } : p)) };
}

export function hasNotes(s: Score): boolean {
  return s.parts.some((p) => p.measures.some((m) => m.events.some((e) => e.kind === 'note')));
}

export function setScoreMeta(
  s: Score,
  patch: Partial<Pick<Score, 'title' | 'composer' | 'tempoBpm' | 'keyFifths' | 'mode' | 'timeSig'>>,
): Score {
  if (patch.timeSig && (patch.timeSig.beats !== s.timeSig.beats || patch.timeSig.beatType !== s.timeSig.beatType)) {
    if (hasNotes(s)) throw new EditError('Cambiar el compás de una partitura que ya tiene notas (rebarrado) está planeado. Por ahora, empezá una partitura nueva.');
    const parts = s.parts.map((p) => ({ ...p, measures: p.measures.map(() => emptyMeasure()) }));
    return { ...s, ...patch, parts, chords: [] };
  }
  if (patch.tempoBpm !== undefined && (patch.tempoBpm < 20 || patch.tempoBpm > 400)) {
    throw new EditError('El tempo tiene que estar entre 20 y 400 BPM');
  }
  return { ...s, ...patch };
}

export function findEventCursor(s: Score, eventId: string): Cursor | null {
  for (const p of s.parts)
    for (let mi = 0; mi < p.measures.length; mi++) {
      const ei = p.measures[mi].events.findIndex((e) => e.id === eventId);
      if (ei >= 0) return { partId: p.id, measureIndex: mi, eventIndex: ei };
    }
  return null;
}

/** Most recent note pitch before the cursor in the same part (for nearest-octave entry). */
export function previousPitch(s: Score, c: Cursor): Pitch | null {
  let cur: Cursor | null = previousCursor(s, c);
  while (cur) {
    const e = getEvent(s, cur);
    if (e?.kind === 'note') return e.pitches[0];
    cur = previousCursor(s, cur);
  }
  return null;
}

/**
 * Write a note (or rest when `pitches` is null) of any length at the cursor. If it doesn't fit in the
 * measure, it is split at the barline (and at beats where needed) and tied — like MuseScore/Dorico.
 */
export function writeSpanning(s: Score, c: Cursor, pitches: Pitch[] | null, totalTicks: number): EditResult & { firstId: string } {
  const pi = partIndex(s, c.partId);
  let score = s;
  let cur = c;
  let left = totalTicks;
  let firstId = '';
  let lastPos: Cursor | null = null;
  const total = measureTicks(s.timeSig);
  while (left > 0) {
    const m = score.parts[pi].measures[cur.measureIndex];
    const idx = Math.min(cur.eventIndex, m.events.length - 1);
    const start = onsets(m, s.timeSig)[idx];
    const chunk = Math.min(left, total - start);
    for (const d of splitDurations(start, chunk, s.timeSig)) {
      const ev: MusicEvent = pitches
        ? { kind: 'note', id: newId('n'), pitches: sortPitches(pitches.map((p) => ({ ...p }))), duration: d, tieToNext: true }
        : { kind: 'rest', id: newId('r'), duration: d };
      firstId ||= ev.id;
      const m2 = score.parts[pi].measures[cur.measureIndex];
      lastPos = { ...cur, eventIndex: Math.min(cur.eventIndex, m2.events.length - 1) };
      const r = writeEvent(score, cur, ev);
      score = r.score;
      cur = r.cursor;
    }
    left -= chunk;
  }
  if (pitches && lastPos) score = updateEvent(score, lastPos, (e) => ({ ...(e as NoteEvent), tieToNext: false }));
  return { score, cursor: cur, firstId };
}

export function setDynamic(s: Score, c: Cursor, d: Dynamic | null): Score {
  return updateEvent(s, c, (e) => {
    const n = requireNote(e);
    const { dynamic: _old, ...rest } = n;
    return d ? { ...rest, dynamic: d } : rest;
  });
}

/** Set (or remove with null) the chord symbol at a measure position. */
export function setChordAt(
  s: Score,
  measureIndex: number,
  offset: number,
  chord: Omit<ChordSymbol, 'id' | 'measureIndex' | 'offset'> | null,
): Score {
  const others = (s.chords ?? []).filter((c) => !(c.measureIndex === measureIndex && c.offset === offset));
  const chords = chord ? [...others, { ...chord, id: newId('h'), measureIndex, offset }] : others;
  chords.sort((a, b) => a.measureIndex - b.measureIndex || a.offset - b.offset);
  return { ...s, chords };
}

export function chordAt(s: Score, measureIndex: number, offset: number): ChordSymbol | undefined {
  return s.chords?.find((c) => c.measureIndex === measureIndex && c.offset === offset);
}

/** Tick offset of the event at the cursor within its measure. */
export function cursorOffset(s: Score, c: Cursor): number {
  const m = s.parts[partIndex(s, c.partId)].measures[c.measureIndex];
  return onsets(m, s.timeSig)[Math.min(c.eventIndex, m.events.length - 1)];
}

function toggleIn(list: number[] | undefined, v: number): number[] {
  const l = list ?? [];
  return l.includes(v) ? l.filter((x) => x !== v) : [...l, v].sort((a, b) => a - b);
}
export function toggleRepeatStart(s: Score, measureIndex: number): Score {
  return { ...s, repeatStarts: toggleIn(s.repeatStarts, measureIndex) };
}
export function toggleRepeatEnd(s: Score, measureIndex: number): Score {
  return { ...s, repeatEnds: toggleIn(s.repeatEnds, measureIndex) };
}

/**
 * Volta (1st/2nd ending) at a measure. Toggling the number a measure already has removes it from the
 * bracket; otherwise the measure joins an adjacent bracket with that number or starts a new one.
 */
export function toggleVolta(s: Score, measureIndex: number, number: number): Score {
  let vs = [...(s.voltas ?? [])];
  const here = vs.find((v) => measureIndex >= v.start && measureIndex <= v.end);
  if (here) {
    vs = vs.filter((v) => v !== here);
    if (here.number === number) {
      if (here.start < measureIndex) vs.push({ ...here, end: measureIndex - 1 });
      if (here.end > measureIndex) vs.push({ ...here, start: measureIndex + 1 });
      return { ...s, voltas: vs.sort((a, b) => a.start - b.start) };
    }
  }
  const before = vs.find((v) => v.number === number && v.end === measureIndex - 1);
  if (before) vs = vs.map((v) => (v === before ? { ...v, end: measureIndex } : v));
  else vs.push({ start: measureIndex, end: measureIndex, number });
  return { ...s, voltas: vs.sort((a, b) => a.start - b.start) };
}

/** Notes of a part in order, with their cursors. */
function partNotes(s: Score, partId: string): { e: NoteEvent; c: Cursor }[] {
  const p = s.parts[partIndex(s, partId)];
  return p.measures.flatMap((m, mi) => m.events.flatMap((e, ei) => (e.kind === 'note' ? [{ e, c: { partId, measureIndex: mi, eventIndex: ei } }] : [])));
}

function patchNotes(s: Score, partId: string, patch: Map<string, Partial<NoteEvent>>): Score {
  return {
    ...s,
    parts: s.parts.map((p) =>
      p.id !== partId ? p : {
        ...p,
        measures: p.measures.map((m) => ({
          ...m,
          events: m.events.map((e) => {
            const x = patch.get(e.id);
            if (!x || e.kind !== 'note') return e;
            const n: NoteEvent = { ...e, ...x };
            if (!n.slurStart) delete n.slurStart;
            if (!n.slurStop) delete n.slurStop;
            return n;
          }),
        })),
      },
    ),
  };
}

/**
 * Slur command on the selected note: if it starts a slur, the slur is removed; if it ends one, the
 * slur is extended to the next note; otherwise a new slur goes from it to the next note.
 */
export function toggleSlur(s: Score, c: Cursor): { score: Score; message: string } {
  const e = getEvent(s, c);
  if (e?.kind !== 'note') throw new EditError('Seleccioná la nota donde empieza la ligadura');
  const notes = partNotes(s, c.partId);
  const k = notes.findIndex((x) => x.e.id === e.id);
  const findStop = (from: number) => notes.findIndex((x, j) => j > from && x.e.slurStop);
  const patch = new Map<string, Partial<NoteEvent>>();
  if (e.slurStart) {
    const stop = findStop(k);
    patch.set(e.id, { slurStart: false });
    if (stop >= 0) patch.set(notes[stop].e.id, { ...(patch.get(notes[stop].e.id) ?? {}), slurStop: false });
    return { score: patchNotes(s, c.partId, patch), message: 'Ligadura quitada' };
  }
  const next = notes[k + 1];
  if (!next) throw new EditError('Una ligadura necesita una nota siguiente');
  if (e.slurStop) {
    patch.set(e.id, { slurStop: false });
    patch.set(next.e.id, { slurStop: true });
    return { score: patchNotes(s, c.partId, patch), message: 'Ligadura extendida a la nota siguiente' };
  }
  // Inside another slur? Slurs don't nest.
  let open = false;
  for (let j = 0; j < k; j++) {
    if (notes[j].e.slurStart) open = true;
    if (notes[j].e.slurStop) open = false;
  }
  if (open) throw new EditError('Esta nota ya está bajo una ligadura (no se pueden anidar)');
  patch.set(e.id, { slurStart: true });
  patch.set(next.e.id, { slurStop: true });
  return { score: patchNotes(s, c.partId, patch), message: 'Ligadura a la nota siguiente (apretá de nuevo en su última nota para extenderla)' };
}

export function setPartTab(s: Score, partId: string, on: boolean): Score {
  const p = s.parts[partIndex(s, partId)];
  if (on && !getInstrument(p.instrumentId).tuning) throw new EditError(`${p.name} no tiene tablatura`);
  return updatePart(s, partId, { tab: on } as Partial<Part>);
}

export { ticks };
