import { describe, expect, it } from 'vitest';
import * as cmd from '../src/app/commands';
import { EditorAction, EditorState, editorReducer, initEditor } from '../src/app/editorState';
import { dur } from '../src/domain/duration';
import { updatePart } from '../src/domain/operations';
import { pitchName } from '../src/domain/pitch';
import { createScore } from '../src/domain/score';
import { validateScore } from '../src/domain/validation';
import { toMusicXML } from '../src/io/musicxml-export';

const start = () => initEditor(createScore({ title: 'T', keyFifths: 2, measures: 2, instruments: [{ id: 'violin', name: 'Violin' }] }));
const run = (st: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, st);
const edit = (fn: ReturnType<typeof cmd.enterLetter>): EditorAction => ({ type: 'edit', fn });
const notes = (st: EditorState) =>
  st.present.parts[0].measures.flatMap((m) => m.events).filter((e) => e.kind === 'note').map((e) => (e.kind === 'note' ? e.pitches.map(pitchName).join('+') + ':' + e.duration.type + '.'.repeat(e.duration.dots) : ''));

describe('editor state', () => {
  it('letter entry applies the key signature and nearest octave', () => {
    const st = run(start(), edit(cmd.enterLetter('F')), edit(cmd.enterLetter('A')), edit(cmd.enterLetter('D')));
    expect(notes(st)).toEqual(['F♯4:quarter', 'A4:quarter', 'D5:quarter']);
  });

  it('shift+letter stacks a chord above the selected note', () => {
    const st = run(start(), edit(cmd.enterLetter('D')), edit(cmd.addLetterToChord('F')), edit(cmd.addLetterToChord('A')));
    expect(notes(st)).toEqual(['D5+F♯5+A5:quarter']);
  });

  it('undo/redo restore exact snapshots and the cursor where the edit happened', () => {
    let st = run(start(), edit(cmd.enterLetter('D')), edit(cmd.enterLetter('E')));
    const afterTwo = st.present;
    const cursorBeforeE = { ...st.cursor, eventIndex: 1 };
    st = run(st, { type: 'undo' });
    expect(notes(st)).toEqual(['D5:quarter']);
    expect(st.cursor).toEqual(cursorBeforeE);
    st = run(st, { type: 'redo' });
    expect(st.present).toBe(afterTwo);
    // A new edit after undo discards the redo branch
    st = run(st, { type: 'undo' }, edit(cmd.enterLetter('G')));
    expect(st.future).toEqual([]);
    expect(notes(st)).toEqual(['D5:quarter', 'G5:quarter']); // a 4th up beats a 5th down
  });

  it('many random edits + full undo returns to the original, valid at every step', () => {
    let st = start();
    const original = st.present;
    const letters = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 60; i++) {
      const r = rnd();
      if (r < 0.15) st = run(st, { type: 'duration', duration: dur((['eighth', 'quarter', 'half', '16th'] as const)[Math.floor(rnd() * 4)]) });
      else if (r < 0.25) st = run(st, edit(cmd.semitone(rnd() < 0.5 ? 1 : -1)));
      else if (r < 0.32) st = run(st, edit(cmd.deleteSelected()));
      else if (r < 0.4) st = run(st, edit(cmd.move(rnd() < 0.5 ? -1 : 1)));
      else if (r < 0.45) st = run(st, edit(cmd.enterRest()));
      else st = run(st, edit(cmd.enterLetter(letters[Math.floor(rnd() * 7)])));
      expect(validateScore(st.present).filter((x) => x.level === 'error')).toEqual([]);
    }
    while (st.past.length) st = run(st, { type: 'undo' });
    expect(st.present).toBe(original);
  });

  it('duration keys change only the next note after entry, but re-value a clicked note', () => {
    let st = run(start(), edit(cmd.enterLetter('D')), { type: 'duration', duration: dur('half') });
    expect(notes(st)).toEqual(['D5:quarter']); // just-entered note untouched
    const id = st.present.parts[0].measures[0].events[0].id;
    st = run(st, { type: 'selectEvent', eventId: id }, { type: 'duration', duration: 'toggleDot' });
    expect(notes(st)).toEqual(['D5:quarter.']);
    expect(validateScore(st.present).filter((x) => x.level === 'error')).toEqual([]);
  });

  it('errors are reported as messages, not thrown, and leave the score untouched', () => {
    let st = run(start(), edit(cmd.enterLetter('D')));
    const before = st.present;
    st = run(st, edit(cmd.chordSymbol('H#zz')));
    expect(st.present).toBe(before);
    expect(st.message?.level).toBe('error');
  });

  it('a value that crosses the barline is split and tied, as one undo step', () => {
    let st = run(start(), { type: 'duration', duration: dur('half', 1) }, edit(cmd.enterLetter('D')));
    st = run(st, { type: 'duration', duration: dur('half') }, edit(cmd.enterLetter('E')));
    const [m1, m2] = st.present.parts[0].measures;
    expect(m1.events.at(-1)).toMatchObject({ kind: 'note', duration: dur('quarter'), tieToNext: true });
    expect(m2.events[0]).toMatchObject({ kind: 'note', duration: dur('quarter') });
    expect(st.message?.text).toMatch(/ligad/);
    st = run(st, { type: 'undo' });
    expect(st.present.parts[0].measures[1].events[0].kind).toBe('rest');
  });

  it('slider moves coalesce into one undo step', () => {
    let st = start();
    const pid = st.present.parts[0].id;
    for (const v of [0.7, 0.6, 0.5, 0.4]) st = run(st, { type: 'edit', fn: (s) => ({ score: updatePart(s, pid, { volume: v }) }), coalesce: 'vol' });
    expect(st.past).toHaveLength(1);
    st = run(st, { type: 'undo' });
    expect(st.present.parts[0].volume).toBe(0.8);
  });

  it('a just-written score exports MusicXML with the expected key and accidental logic', () => {
    const st = run(start(), edit(cmd.enterLetter('F')), edit(cmd.alter(0)));
    const xml = toMusicXML(st.present);
    expect(xml).toContain('<fifths>2</fifths>');
    expect(xml).toContain('<accidental>natural</accidental>');
  });
});
