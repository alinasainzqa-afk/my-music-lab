import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import { describe, expect, it } from 'vitest';
import { dur } from '../src/domain/duration';
import { Cursor, toggleRepeatEnd, toggleRepeatStart, toggleSlur, toggleVolta, writeNote } from '../src/domain/operations';
import { parsePitch } from '../src/domain/pitch';
import { NoteEvent, Score, createScore } from '../src/domain/score';
import { buildTimeline, playbackOrder } from '../src/domain/timeline';
import { INTERVALS, transposeScore } from '../src/domain/transpose';
import { validateScore } from '../src/domain/validation';
import { toMidiFile } from '../src/io/midi-export';
import { toMusicXML } from '../src/io/musicxml-export';
import { fromMusicXML } from '../src/io/musicxml-import';
import { Midi } from '@tonejs/midi';

const at = (s: Score, mi = 0, ei = 0): Cursor => ({ partId: s.parts[0].id, measureIndex: mi, eventIndex: ei });
const notes = (s: Score) => s.parts[0].measures.flatMap((m) => m.events).filter((e): e is NoteEvent => e.kind === 'note');
const warnings = (s: Score) => validateScore(s).map((i) => i.message);

function scale(measures = 2): Score {
  let s = createScore({ title: 'S', measures, instruments: [{ id: 'violin', name: 'Violin' }] });
  let c = at(s);
  for (const p of ['G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F#5', 'G5'].slice(0, measures * 4)) ({ score: s, cursor: c } = writeNote(s, c, [parsePitch(p)], dur('quarter')));
  return s;
}
const flags = (s: Score) => notes(s).map((n) => `${n.slurStart ? '(' : ''}${n.slurStop ? ')' : ''}` || '.');

describe('slurs', () => {
  it('start, extend across the barline, and remove', () => {
    let s = scale();
    s = toggleSlur(s, at(s, 0, 2)).score; // B4 → C5
    expect(flags(s)).toEqual(['.', '.', '(', ')', '.', '.', '.', '.']);
    s = toggleSlur(s, at(s, 0, 3)).score; // extend from C5 to D5 (next measure)
    expect(flags(s)).toEqual(['.', '.', '(', '.', ')', '.', '.', '.']);
    expect(warnings(s)).toEqual([]);
    s = toggleSlur(s, at(s, 0, 2)).score; // remove from its start
    expect(flags(s)).toEqual(Array(8).fill('.'));
  });
  it('cannot nest, and chained phrases share a note', () => {
    let s = scale();
    s = toggleSlur(s, at(s, 0, 0)).score;
    s = toggleSlur(s, at(s, 0, 1)).score; // extend to B4
    expect(() => toggleSlur(s, at(s, 0, 1))).toThrow(/no se pueden anidar/);
    s = toggleSlur(s, at(s, 0, 2)).score; // B4 ends the first slur → extends it
    expect(flags(s).slice(0, 4)).toEqual(['(', '.', '.', ')']);
  });
  it('warns about broken slurs', () => {
    let s = scale(1);
    s = toggleSlur(s, at(s, 0, 0)).score;
    s = writeNote(s, at(s, 0, 1), [parsePitch('A4')], dur('quarter')).score; // overwrite removes the stop
    expect(warnings(s).some((w) => w.includes('nunca se cierra'))).toBe(true);
  });
  it('survive transposition, MusicXML round trip, and render in Verovio', async () => {
    let s = scale();
    s = toggleSlur(s, at(s, 0, 0)).score;
    s = toggleSlur(s, at(s, 0, 1)).score;
    s = transposeScore(s, INTERVALS.M2).score;
    const back = fromMusicXML(toMusicXML(s));
    expect(back.warnings).toEqual([]);
    expect(flags(back.score)).toEqual(flags(s));
    const tk = new VerovioToolkit(await createVerovioModule());
    tk.loadData(toMusicXML(s, { forEngraving: true }));
    expect((tk.getMEI().match(/<slur /g) ?? []).length).toBe(1);
  });
});

/** |: A B |1. C :|2. D | E  (5 measures, one whole note each) */
function voltaForm(): Score {
  let s = createScore({ title: 'V', measures: 5, instruments: [{ id: 'violin', name: 'Violin' }] });
  let c = at(s);
  for (const p of ['A4', 'B4', 'C5', 'D5', 'E5']) ({ score: s, cursor: c } = writeNote(s, c, [parsePitch(p)], dur('whole')));
  s = toggleRepeatStart(s, 0);
  s = toggleRepeatEnd(s, 2);
  s = toggleVolta(s, 2, 1);
  return toggleVolta(s, 3, 2);
}

describe('1st and 2nd endings', () => {
  it('play the right ending each time', () => {
    expect(playbackOrder(voltaForm())).toEqual([0, 1, 2, 0, 1, 3, 4, 5]); // m.6 is the empty measure entry appended
    // MIDI follows the same order
    const midi = new Midi(toMidiFile(voltaForm())).tracks[0].notes.map((n) => n.midi);
    expect(midi).toEqual([69, 71, 72, 69, 71, 74, 76]);
    expect(buildTimeline(voltaForm()).notes).toHaveLength(7);
  });
  it('multi-measure endings and the form without a start-repeat', () => {
    let s = createScore({ title: 'V', measures: 6, instruments: [{ id: 'violin', name: 'Violin' }] });
    s = toggleVolta(toggleVolta(s, 1, 1), 2, 1); // 1st ending over m.2–3
    s = toggleRepeatEnd(s, 2);
    s = toggleVolta(toggleVolta(s, 3, 2), 4, 2); // 2nd ending over m.4–5
    expect(s.voltas).toEqual([{ start: 1, end: 2, number: 1 }, { start: 3, end: 4, number: 2 }]);
    expect(playbackOrder(s)).toEqual([0, 1, 2, 0, 3, 4, 5]);
    expect(validateScore(s)).toEqual([]);
    // toggling a middle measure off splits the bracket; toggling an end shrinks it
    expect(toggleVolta(s, 4, 2).voltas).toEqual([{ start: 1, end: 2, number: 1 }, { start: 3, end: 3, number: 2 }]);
  });
  it('warns when a 1st ending has no end-repeat', () => {
    const s = toggleVolta(createScore({ title: 'V', measures: 3, instruments: [{ id: 'violin', name: 'Violin' }] }), 1, 1);
    expect(warnings(s).some((w) => w.includes('no tiene barra de repetición'))).toBe(true);
  });
  it('round-trip through MusicXML and render as ending brackets', async () => {
    const s = voltaForm();
    const back = fromMusicXML(toMusicXML(s));
    expect(back.warnings).toEqual([]);
    expect(back.score.voltas).toEqual(s.voltas);
    expect(playbackOrder(back.score)).toEqual(playbackOrder(s));
    const tk = new VerovioToolkit(await createVerovioModule());
    tk.loadData(toMusicXML(s, { forEngraving: true }));
    const mei = tk.getMEI();
    expect((mei.match(/<ending /g) ?? []).length).toBe(2);
    expect(mei).toMatch(/<ending [^>]*n="1"/);
    expect(mei).toMatch(/<ending [^>]*n="2"/);
  });
});
