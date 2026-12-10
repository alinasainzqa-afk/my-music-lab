/** Editor commands as EditFns (keyboard, palette and piano all go through here). */
import { ArrangeResult } from '../domain/arrange';
import { chordName, parseChord } from '../domain/chords';
import { Duration, dur, measureTicks, ticks } from '../domain/duration';
import { defaultEntryPitch, getInstrument } from '../domain/instruments';
import {
  Cursor,
  EditError,
  addChordPitch,
  changeDuration,
  cursorOffset,
  deleteEvent,
  findEventCursor,
  getEvent,
  nextCursor,
  previousCursor,
  previousPitch,
  setAlter,
  setChordAt,
  setDynamic,
  shiftOctave,
  shiftSemitones,
  tieForward,
  toggleArticulation,
  toggleRepeatEnd,
  toggleRepeatStart,
  toggleSlur,
  toggleVolta,
  writeNote,
  writeRest,
  writeSpanning,
} from '../domain/operations';
import { Pitch, Step, diatonicIndex, keyAlter, nearestOctave, toMidi } from '../domain/pitch';
import { Articulation, Dynamic, Score } from '../domain/score';
import { EditFn, EditorState } from './editorState';

function selectedCursor(s: Score, st: EditorState): Cursor {
  const c = st.selection ? findEventCursor(s, st.selection) : null;
  if (!c) throw new EditError('Primero seleccioná una nota (hacé clic en ella o escribí una)');
  return c;
}

function partOf(s: Score, c: Cursor) {
  return s.parts.find((p) => p.id === c.partId)!;
}

/** Room left in the measure from the cursor, in ticks. */
function roomAt(s: Score, c: Cursor): number {
  return measureTicks(s.timeSig) - cursorOffset(s, c);
}

/** Write at the cursor; values that cross the barline are split and tied automatically. */
function enter(pitches: Pitch[] | null): EditFn {
  return (s, st) => {
    const len = ticks(st.inputDuration);
    if (len <= roomAt(s, st.cursor)) {
      const r = pitches ? writeNote(s, st.cursor, pitches, st.inputDuration) : writeRest(s, st.cursor, st.inputDuration);
      const written = getEvent(r.score, { ...st.cursor })!;
      return { score: r.score, cursor: r.cursor, selection: written.id, source: 'entry' };
    }
    const r = writeSpanning(s, st.cursor, pitches, len);
    return { score: r.score, cursor: r.cursor, selection: r.firstId, source: 'entry', message: pitches ? 'Dividida en la barra de compás y ligada' : 'Silencio dividido en la barra de compás' };
  };
}

export function enterPitch(p: Pitch): EditFn {
  return enter([p]);
}

/** Letter entry: key-signature alteration, nearest octave to the previous note. */
export function enterLetter(step: Step): EditFn {
  return (s, st) => {
    const prev = previousPitch(s, st.cursor) ?? defaultEntryPitch(partOf(s, st.cursor).instrumentId);
    const p = nearestOctave(step, keyAlter(step, s.keyFifths), prev);
    return enterPitch(p)(s, st);
  };
}

/** Shift+letter: add the letter above the top note of the selected chord. */
export function addLetterToChord(step: Step): EditFn {
  return (s, st) => {
    const c = selectedCursor(s, st);
    const e = getEvent(s, c);
    if (e?.kind !== 'note') throw new EditError('Seleccioná una nota para armar un acorde sobre ella');
    const top = e.pitches.at(-1)!;
    let p: Pitch = { step, alter: keyAlter(step, s.keyFifths), octave: top.octave };
    while (diatonicIndex(p) <= diatonicIndex(top)) p = { ...p, octave: p.octave + 1 };
    return { score: addChordPitch(s, c, p), selection: e.id };
  };
}

export function addPitchToChord(p: Pitch): EditFn {
  return (s, st) => {
    const c = selectedCursor(s, st);
    return { score: addChordPitch(s, c, p) };
  };
}

export function enterRest(): EditFn {
  return enter(null);
}

/** Chord symbol at the cursor's beat. Empty text removes it. */
export function chordSymbol(text: string): EditFn {
  return (s, st) => {
    const off = cursorOffset(s, st.cursor);
    if (!text.trim()) return { score: setChordAt(s, st.cursor.measureIndex, off, null), message: 'Cifrado quitado' };
    const c = parseChord(text);
    if (!c) throw new EditError(`"${text}" no es un cifrado que entienda (probá C, Am7, F#m7b5, Bb/D, G7sus4, Cmaj7, E°7)`);
    return { score: setChordAt(s, st.cursor.measureIndex, off, c), message: `${chordName(c)} en el c.${st.cursor.measureIndex + 1}` };
  };
}

export const dynamic = (d: Dynamic | null): EditFn => (s, st) => ({ score: setDynamic(s, selectedCursor(s, st), d) });
export const repeatStart = (): EditFn => (s, st) => ({ score: toggleRepeatStart(s, st.cursor.measureIndex) });
export const slur = (): EditFn => (s, st) => toggleSlur(s, selectedCursor(s, st));
export const volta = (n: 1 | 2): EditFn => (s, st) => ({ score: toggleVolta(s, st.cursor.measureIndex, n) });
export const repeatEnd = (): EditFn => (s, st) => ({ score: toggleRepeatEnd(s, st.cursor.measureIndex) });

/** Arranger results become an undoable edit whose message carries the first explanation line. */
export function arrangement(fn: (s: Score) => ArrangeResult, onExplain: (lines: string[]) => void): EditFn {
  return (s) => {
    const r = fn(s);
    onExplain(r.explanation);
    const c = { partId: r.partId, measureIndex: 0, eventIndex: 0 };
    return { score: r.score, cursor: c, selection: null, message: r.explanation[0] };
  };
}

export function changeSelectedDuration(d: Duration): EditFn {
  return (s, st) => {
    const c = selectedCursor(s, st);
    const r = changeDuration(s, c, d);
    return { score: r.score, cursor: c, selection: getEvent(r.score, c)!.id, source: 'click' };
  };
}

export const semitone = (n: number): EditFn => (s, st) => ({ score: shiftSemitones(s, selectedCursor(s, st), n) });
export const octave = (n: number): EditFn => (s, st) => ({ score: shiftOctave(s, selectedCursor(s, st), n) });
export const alter = (a: number): EditFn => (s, st) => ({ score: setAlter(s, selectedCursor(s, st), a) });
export const articulation = (a: Articulation): EditFn => (s, st) => ({ score: toggleArticulation(s, selectedCursor(s, st), a) });

export const deleteSelected = (): EditFn => (s, st) => {
  const c = selectedCursor(s, st);
  const score = deleteEvent(s, c);
  return { score, cursor: c, selection: null };
};

export const tie = (): EditFn => (s, st) => {
  const c = selectedCursor(s, st);
  const e = getEvent(s, c)!;
  const r = tieForward(s, c, e.duration);
  const written = getEvent(r.score, previousCursor(r.score, r.cursor)!)!;
  return { score: r.score, cursor: r.cursor, selection: written.id, source: 'entry' };
};

export const move = (dir: -1 | 1): EditFn => (s, st) => {
  const c = dir < 0 ? previousCursor(s, st.cursor) : nextCursor(s, st.cursor);
  if (!c) return { score: s };
  return { score: s, cursor: c, selection: getEvent(s, c)!.id, source: 'click' };
};

/** Move the cursor to the same measure in the previous/next part. */
export const movePart = (dir: -1 | 1): EditFn => (s, st) => {
  const i = s.parts.findIndex((p) => p.id === st.cursor.partId) + dir;
  if (i < 0 || i >= s.parts.length) return { score: s };
  const c = { partId: s.parts[i].id, measureIndex: st.cursor.measureIndex, eventIndex: 0 };
  return { score: s, cursor: c, selection: getEvent(s, c)!.id, source: 'click' };
};

export function toggleDot(d: Duration): Duration {
  return dur(d.type, d.dots ? 0 : 1);
}

export function midiOf(p: Pitch) {
  return toMidi(p);
}

export function durationKey(key: string): Duration | null {
  const map: Record<string, Duration> = { '2': dur('32nd'), '3': dur('16th'), '4': dur('eighth'), '5': dur('quarter'), '6': dur('half'), '7': dur('whole') };
  return map[key] ?? null;
}

export function cursorLabel(s: Score, c: Cursor): string {
  const p = partOf(s, c);
  if (!p) return '';
  const m = p.measures[c.measureIndex];
  let t = 0;
  for (let i = 0; i < c.eventIndex; i++) t += m.events[i].kind === 'rest' && (m.events[i] as { measureRest?: boolean }).measureRest ? 0 : ticks(m.events[i].duration);
  const beat = 1 + t / ((960 * 4) / s.timeSig.beatType);
  return `${p.name} · c.${c.measureIndex + 1} · tiempo ${Number.isInteger(beat) ? beat : beat.toFixed(2)}`;
}

export function instrumentName(id: string) {
  return getInstrument(id).name;
}
