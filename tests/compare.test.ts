import { describe, expect, it } from 'vitest';
import { parseChord } from '../src/domain/chords';
import { diffScores } from '../src/domain/diff';
import { dur } from '../src/domain/duration';
import { Cursor, addPart, setChordAt, setDynamic, shiftSemitones, toggleRepeatEnd, writeNote } from '../src/domain/operations';
import { parsePitch } from '../src/domain/pitch';
import { Score, createScore } from '../src/domain/score';
import { INTERVALS, transposeScore } from '../src/domain/transpose';

const at = (s: Score, mi = 0, ei = 0, pi = 0): Cursor => ({ partId: s.parts[pi].id, measureIndex: mi, eventIndex: ei });

function melody(): Score {
  let s = createScore({ title: 'Tune', keyFifths: 2, measures: 3, instruments: [{ id: 'violin', name: 'Violin' }] });
  let c = at(s);
  for (const p of ['D5', 'E5', 'F#5', 'G5', 'A5', 'B5', 'A5', 'F#5']) ({ score: s, cursor: c } = writeNote(s, c, [parsePitch(p)], dur('quarter')));
  return setChordAt(s, 0, 0, parseChord('D')!);
}

describe('version diff', () => {
  it('identical scores have no changes', () => {
    const s = melody();
    expect(diffScores(s, structuredClone(s)).identical).toBe(true);
  });

  it('reports a changed note by measure and beat, and marks both events', () => {
    const a = melody();
    const b = shiftSemitones(a, at(a, 1, 2), 1); // A5 → A♯5 on beat 3 of m.2
    const d = diffScores(a, b);
    expect(d.changedMeasures).toEqual([1]);
    expect(d.measures[0]).toMatchObject({ measureIndex: 1, where: 'Violin', details: ['tiempo 3: La5 negra → La♯5 negra'] });
    expect(d.aEvents.size).toBe(1);
    expect(d.bEvents.size).toBe(1);
  });

  it('reports rhythm, dynamics, chord symbols, repeats, parts and global changes', () => {
    const a = melody();
    let b = writeNote(a, at(a, 0, 0), [parsePitch('D5')], dur('half')).score; // rhythm change in m.1
    b = setDynamic(b, at(b, 1, 0), 'f');
    b = setChordAt(b, 1, 0, parseChord('Bm7')!);
    b = toggleRepeatEnd(b, 1);
    b = addPart(b, 'bass');
    b = { ...b, tempoBpm: 120 };
    const d = diffScores(a, b);
    expect(d.global).toContain('Tempo: ♩=96 → ♩=120');
    expect(d.global).toContain('Parte agregada: Bajo eléctrico');
    const where = d.measures.map((m) => `${m.measureIndex + 1}:${m.where}`);
    expect(where).toEqual(expect.arrayContaining(['1:Violin', '2:Violin', '2:Cifrado', '2:Repeticiones']));
    expect(d.measures.find((m) => m.where === 'Violin' && m.measureIndex === 0)!.details[0]).toBe('tiempo 1: Re5 negra → Re5 blanca');
    expect(d.measures.find((m) => m.where === 'Violin' && m.measureIndex === 1)!.details[0]).toMatch(/\[f\]/);
  });

  it('a transposition is a key change plus every note', () => {
    const a = melody();
    const b = transposeScore(a, INTERVALS.M2).score;
    const d = diffScores(a, b);
    expect(d.global).toContain('Tonalidad: Re mayor → Mi mayor');
    expect(d.changedMeasures).toEqual([0, 1]);
    expect(d.bEvents.size).toBe(8);
  });
});
