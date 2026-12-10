import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import { describe, expect, it } from 'vitest';
import { chordName, parseChord } from '../src/domain/chords';
import { dur } from '../src/domain/duration';
import { Progression, analyzeChord } from '../src/domain/harmony';
import {
  Cursor, copyMeasures, deleteMeasures, deleteSection, duplicateSection, insertMeasures, moveSection, sectionRanges, setChordAt, setSection, toggleRepeatEnd, toggleVolta, writeNote,
} from '../src/domain/operations';
import { parsePitch, pitchName } from '../src/domain/pitch';
import { NoteEvent, Score, createScore } from '../src/domain/score';
import { validateScore } from '../src/domain/validation';
import { toMusicXML } from '../src/io/musicxml-export';
import { fromMusicXML } from '../src/io/musicxml-import';
import { keyFifthsOf, progressionToScore, scoreKey, scoreProgression } from '../src/improv/develop';
import { defaultProgression } from '../src/improv/styles';

const at = (s: Score, mi = 0, ei = 0): Cursor => ({ partId: s.parts[0].id, measureIndex: mi, eventIndex: ei });
const errors = (s: Score) => validateScore(s).filter((i) => i.level === 'error').map((i) => i.message);
/** First pitch of each measure (or "-" for a rest measure) */
const firsts = (s: Score) => s.parts[0].measures.map((m) => { const e = m.events.find((x) => x.kind === 'note') as NoteEvent | undefined; return e ? pitchName(e.pitches[0]) : '-'; });
const chordAtMeasure = (s: Score) => s.parts[0].measures.map((_, mi) => (s.chords ?? []).filter((c) => c.measureIndex === mi).map((c) => chordName(c)).join(' ') || '-');

/** 6 measures: one whole note each (C D E F G A), chords on each, sections A (m1–2), B (m3–4), C (m5–6) */
function song(): Score {
  let s = createScore({ title: 'Form', measures: 6, instruments: [{ id: 'violin', name: 'Violin' }, { id: 'bass', name: 'Bass' }] });
  ['C5', 'D5', 'E5', 'F5', 'G5', 'A5'].forEach((p, mi) => {
    s = writeNote(s, at(s, mi), [parsePitch(p)], dur('whole')).score;
    s = setChordAt(s, mi, 0, parseChord(['C', 'Dm', 'Em', 'F', 'G7', 'Am'][mi]));
  });
  // entry appends an empty measure after writing in the last one; this fixture wants exactly six
  s = deleteMeasures(s, 6, s.parts[0].measures.length);
  s = setSection(s, 0, 'A');
  s = setSection(s, 2, 'B');
  s = setSection(s, 4, 'C');
  return s;
}

describe('song form operations', () => {
  it('sections run from their start to the next one', () => {
    expect(sectionRanges(song()).map((r) => `${r.name}:${r.start}-${r.end}`)).toEqual(['A:0-2', 'B:2-4', 'C:4-6']);
  });
  it('rename, annotate and remove a section mark (music untouched)', () => {
    let s = setSection(song(), 2, 'Chorus', 'big, ff');
    expect(sectionRanges(s)[1]).toMatchObject({ name: 'Chorus', note: 'big, ff' });
    s = setSection(s, 2, null);
    expect(sectionRanges(s).map((r) => r.name)).toEqual(['A', 'C']);
    expect(firsts(s)).toEqual(firsts(song()));
  });
  it('inserting measures moves notes, chords, sections, repeats and endings with them', () => {
    let s = toggleRepeatEnd(song(), 3);
    s = toggleVolta(s, 3, 1);
    s = insertMeasures(s, 2, 2);
    expect(firsts(s)).toEqual(['C5', 'D5', '-', '-', 'E5', 'F5', 'G5', 'A5']);
    expect(chordAtMeasure(s)).toEqual(['C', 'Dm', '-', '-', 'Em', 'F', 'G7', 'Am']);
    expect(sectionRanges(s).map((r) => r.start)).toEqual([0, 4, 6]);
    expect(s.repeatEnds).toEqual([5]);
    expect(s.voltas).toEqual([{ start: 5, end: 5, number: 1 }]);
    expect(errors(s)).toEqual([]);
  });
  it('duplicating a section copies all parts and chords right after it, with new ids', () => {
    const s0 = song();
    const s = duplicateSection(s0, sectionRanges(s0)[1].id);
    expect(firsts(s)).toEqual(['C5', 'D5', 'E5', 'F5', 'E5', 'F5', 'G5', 'A5']);
    expect(chordAtMeasure(s)).toEqual(['C', 'Dm', 'Em', 'F', 'Em', 'F', 'G7', 'Am']);
    expect(sectionRanges(s).map((r) => `${r.name}:${r.start}`)).toEqual(['A:0', 'B:2', 'B′:4', 'C:6']);
    expect(s.parts[1].measures).toHaveLength(8);
    const ids = s.parts.flatMap((p) => p.measures.flatMap((m) => [m.id, ...m.events.map((e) => e.id)]));
    expect(new Set(ids).size).toBe(ids.length);
    expect(errors(s)).toEqual([]);
  });
  it('deleting a section removes its measures and marks; later ones move back', () => {
    const s0 = song();
    const s = deleteSection(s0, sectionRanges(s0)[1].id);
    expect(firsts(s)).toEqual(['C5', 'D5', 'G5', 'A5']);
    expect(chordAtMeasure(s)).toEqual(['C', 'Dm', 'G7', 'Am']);
    expect(sectionRanges(s).map((r) => `${r.name}:${r.start}`)).toEqual(['A:0', 'C:2']);
    expect(() => deleteMeasures(s, 0, 4)).toThrow(/at least one measure/);
  });
  it('moving a section reorders music and marks', () => {
    const s0 = song();
    const [a, b, c] = sectionRanges(s0);
    const s = moveSection(s0, c.id, a.id); // C A B
    expect(firsts(s)).toEqual(['G5', 'A5', 'C5', 'D5', 'E5', 'F5']);
    expect(chordAtMeasure(s)).toEqual(['G7', 'Am', 'C', 'Dm', 'Em', 'F']);
    expect(sectionRanges(s).map((r) => `${r.name}:${r.start}`)).toEqual(['C:0', 'A:2', 'B:4']);
    const t = moveSection(s0, a.id, null); // B C A
    expect(sectionRanges(t).map((r) => r.name)).toEqual(['B', 'C', 'A']);
    expect(firsts(t)).toEqual(['E5', 'F5', 'G5', 'A5', 'C5', 'D5']);
    expect(moveSection(s0, b.id, c.id)).toBe(s0); // already before C
  });
  it('copyMeasures does not alias the source events', () => {
    const s0 = song();
    const s = copyMeasures(s0, 0, 1, 6);
    expect(s.parts[0].measures[6].events[0]).not.toBe(s0.parts[0].measures[0].events[0]);
    expect(firsts(s).at(-1)).toBe('C5');
  });
  it('validation catches sections outside the score or on the same measure', () => {
    expect(errors({ ...song(), sections: [{ id: 'x', name: 'Z', start: 9 }] })[0]).toMatch(/outside the score/);
    expect(errors({ ...song(), sections: [{ id: 'x', name: 'A', start: 0 }, { id: 'y', name: 'B', start: 0 }] })[0]).toMatch(/Two sections/);
  });
});

describe('sections in MusicXML and engraving', () => {
  it('round trip as rehearsal marks, including names that need escaping', async () => {
    const s = setSection(song(), 2, 'Bridge & "out"');
    const xml = toMusicXML(s);
    expect(xml).toContain('<rehearsal enclosure="rectangle">Bridge &amp; &quot;out&quot;</rehearsal>');
    const back = fromMusicXML(xml);
    expect(back.warnings).toEqual([]);
    expect(sectionRanges(back.score).map((r) => `${r.name}:${r.start}`)).toEqual(['A:0', 'Bridge & "out":2', 'C:4']);
    const tk = new VerovioToolkit(await createVerovioModule());
    tk.loadData(toMusicXML(s, { forEngraving: true }));
    expect((tk.getMEI().match(/<reh /g) ?? []).length).toBe(3);
  });
});

describe('progression ↔ score', () => {
  it('key signatures come from the tonic spelling', () => {
    const k = (t: string, mode: 'major' | 'minor' = 'major') => keyFifthsOf({ tonic: parseChord(t)!.root, mode });
    expect([k('C'), k('G'), k('F'), k('Bb'), k('F#'), k('Gb'), k('A', 'minor'), k('E', 'minor'), k('D', 'minor'), k('Eb', 'minor'), k('D#', 'minor')]).toEqual([0, 1, -1, -2, 6, -6, 0, 1, -1, -6, 6]);
    expect(() => k('G#')).toThrow(/more than seven/);
  });
  it('a progression becomes chord symbols over full measures, with an arranged bass line', () => {
    const p = defaultProgression('jazz-swing');
    const { score, explanation } = progressionToScore(p, { title: 'ii-V-I', bpm: 140, bass: 'walking', times: 2 });
    expect(score.keyFifths).toBe(-1);
    expect(score.parts.map((x) => x.instrumentId)).toEqual(['violin', 'bass']);
    expect(score.parts[0].measures).toHaveLength(16);
    expect((score.chords ?? []).map((c) => chordName(c)).slice(0, 7)).toEqual(p.chords.map((c) => c.symbol));
    expect(errors(score)).toEqual([]);
    expect(explanation.join(' ')).toMatch(/walking|Walking/);
  });
  it('a section of a score becomes a progression again (same chords, beats, numerals)', () => {
    const p: Progression = { key: { tonic: parseChord('Bb')!.root, mode: 'major' }, chords: ['Cm7', 'F7', 'Bbmaj7', 'G7'].map((x, i) => ({ id: String(i), symbol: chordName(parseChord(x)!), beats: i < 2 ? 2 : 4 })) };
    const { score } = progressionToScore(p, { title: 't', bpm: 100 });
    const key = scoreKey(score);
    expect(chordName({ root: key.tonic, kind: '' })).toBe('B♭');
    const back = scoreProgression(score, 0, score.parts[0].measures.length, key);
    expect(back.chords.map((c) => [c.symbol, c.beats])).toEqual(p.chords.map((c) => [c.symbol, c.beats]));
    expect(back.chords.map((c) => analyzeChord(key, parseChord(c.symbol)!).numeral)).toEqual(['ii7', 'V7', 'Imaj7', 'V7/ii']);
  });
});
