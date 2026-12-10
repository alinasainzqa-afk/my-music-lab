import { Midi } from '@tonejs/midi';
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import { describe, expect, it } from 'vitest';
import { adaptPart, arrangeBass, arrangeComping, guitarVoicings } from '../src/domain/arrange';
import { chordName, chordTones, parseChord, pcName } from '../src/domain/chords';
import { dur, splitDurations, ticks } from '../src/domain/duration';
import { getInstrument } from '../src/domain/instruments';
import {
  Cursor,
  addPart,
  setChordAt,
  setDynamic,
  setPartTab,
  toggleRepeatEnd,
  toggleRepeatStart,
  writeNote,
  writeSpanning,
} from '../src/domain/operations';
import { parsePitch, pitchName, toMidi } from '../src/domain/pitch';
import { NoteEvent, Score, createScore } from '../src/domain/score';
import { assignFrets, bestPositions } from '../src/domain/tab';
import { DYNAMIC_VELOCITY, buildTimeline, playbackOrder } from '../src/domain/timeline';
import { INTERVALS, transposeScore } from '../src/domain/transpose';
import { validateScore } from '../src/domain/validation';
import { patchKeySignature, toMidiFile } from '../src/io/midi-export';
import { fromMidiFile } from '../src/io/midi-import';
import { toMusicXML } from '../src/io/musicxml-export';
import { fromMusicXML } from '../src/io/musicxml-import';

const P = parsePitch;
const errors = (s: Score) => validateScore(s).filter((i) => i.level === 'error');
const allNotes = (s: Score, pi = 0) => s.parts[pi].measures.flatMap((m) => m.events).filter((e): e is NoteEvent => e.kind === 'note');
const base = (instrument = 'violin', measures = 4) => createScore({ title: 'T', measures, instruments: [{ id: instrument, name: getInstrument(instrument).name }] });
const at = (s: Score, mi = 0, ei = 0, pi = 0): Cursor => ({ partId: s.parts[pi].id, measureIndex: mi, eventIndex: ei });

function withChords(s: Score, list: [number, number, string][]): Score {
  for (const [mi, off, txt] of list) s = setChordAt(s, mi, off, parseChord(txt)!);
  return s;
}

describe('split and tie across barlines', () => {
  it('splits within a measure at beat groups', () => {
    expect(splitDurations(0, 2880, { beats: 4, beatType: 4 })).toEqual([dur('half', 1)]);
    expect(splitDurations(480, 960, { beats: 4, beatType: 4 }).map((d) => d.type)).toEqual(['eighth', 'eighth']);
  });
  it('writes a half note on beat 4 as a tied quarter + quarter', () => {
    let s = base();
    s = writeNote(s, at(s), [P('C5')], dur('half', 1)).score;
    const r = writeSpanning(s, at(s, 0, 1), [P('D5')], ticks(dur('half')));
    const tl = buildTimeline(r.score);
    expect(tl.notes.find((n) => n.midi === 74)).toMatchObject({ startTick: 2880, durationTicks: 1920 });
    expect(r.score.parts[0].measures[1].events[0]).toMatchObject({ kind: 'note', duration: dur('quarter') });
    expect(errors(r.score)).toEqual([]);
    expect(r.cursor).toEqual({ ...at(s, 1, 1) });
  });
  it('spans several measures (a long note from mid-bar)', () => {
    const s = base();
    const r = writeSpanning(s, at(s), [P('A4')], 3840 * 2 + 960);
    expect(buildTimeline(r.score).notes).toHaveLength(1);
    expect(buildTimeline(r.score).notes[0].durationTicks).toBe(8640);
    expect(errors(r.score)).toEqual([]);
  });
});

describe('chord symbols', () => {
  it('parses common spellings and names them', () => {
    expect(chordName(parseChord('F#m7b5')!)).toBe('F♯m7♭5');
    expect(chordName(parseChord('Bb/D')!)).toBe('B♭/D');
    expect(parseChord('Cmaj7')!.kind).toBe('maj7');
    expect(parseChord('CΔ7')!.kind).toBe('maj7');
    expect(parseChord('E°7')!.kind).toBe('dim7');
    expect(parseChord('A-7')!.kind).toBe('m7');
    expect(parseChord('H7')).toBeNull();
    expect(parseChord('Cxyz')).toBeNull();
  });
  it('spells chord tones correctly', () => {
    expect(chordTones(parseChord('F#m7b5')!).map(pcName)).toEqual(['F♯', 'A', 'C', 'E']);
    expect(chordTones(parseChord('Edim7')!).map(pcName)).toEqual(['E', 'G', 'B♭', 'D♭']);
    expect(chordTones(parseChord('Ab7')!).map(pcName)).toEqual(['A♭', 'C', 'E♭', 'G♭']);
    expect(chordTones(parseChord('C7sus4')!).map(pcName)).toEqual(['C', 'F', 'G', 'B♭']);
  });
  it('transpose with the score', () => {
    const s = withChords(base(), [[0, 0, 'Am7'], [1, 0, 'Bb/D']]);
    const t = transposeScore(s, INTERVALS.m3).score;
    expect(t.chords!.map(chordName)).toEqual(['Cm7', 'D♭/F']);
  });
});

describe('dynamics', () => {
  it('set velocity and carry forward until the next marking', () => {
    let s = base();
    let c = at(s);
    for (const p of ['C5', 'D5', 'E5', 'F5']) ({ score: s, cursor: c } = writeNote(s, c, [P(p)], dur('quarter')));
    s = setDynamic(s, at(s, 0, 0), 'p');
    s = setDynamic(s, at(s, 0, 2), 'ff');
    expect(buildTimeline(s).notes.map((n) => n.velocity)).toEqual([DYNAMIC_VELOCITY.p, DYNAMIC_VELOCITY.p, DYNAMIC_VELOCITY.ff, DYNAMIC_VELOCITY.ff]);
  });
});

describe('repeats', () => {
  it('expands the playback order', () => {
    let s = base('violin', 5);
    s = toggleRepeatStart(s, 1);
    s = toggleRepeatEnd(s, 2);
    expect(playbackOrder(s)).toEqual([0, 1, 2, 1, 2, 3, 4]);
    // An end-repeat with no start goes back to the beginning
    expect(playbackOrder(toggleRepeatEnd(base('violin', 3), 1))).toEqual([0, 1, 0, 1, 2]);
    // Two sections in a row
    let t = base('violin', 4);
    t = toggleRepeatEnd(toggleRepeatEnd(t, 1), 3);
    expect(playbackOrder(t)).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
    // Toggling twice removes it
    expect(toggleRepeatStart(toggleRepeatStart(base(), 1), 1).repeatStarts).toEqual([]);
  });
  it('MIDI export plays the repeat', () => {
    let s = base('violin', 2);
    s = writeNote(s, at(s), [P('C5')], dur('whole')).score;
    s = toggleRepeatEnd(s, 0);
    expect(new Midi(toMidiFile(s)).tracks[0].notes.map((n) => n.ticks)).toEqual([0, 1920]); // 480 ppq: measure = 1920
  });
});

describe('tablature', () => {
  it('finds standard positions', () => {
    expect(bestPositions([P('A3')], 'guitar')).toEqual([{ string: 3, fret: 2 }]);
    // Open C major: C3 E3 G3 C4 E4 → x32010
    expect(bestPositions(['C3', 'E3', 'G3', 'C4', 'E4'].map(P), 'guitar')).toEqual([
      { string: 5, fret: 3 }, { string: 4, fret: 2 }, { string: 3, fret: 0 }, { string: 2, fret: 1 }, { string: 1, fret: 0 },
    ]);
    expect(bestPositions([P('E1')], 'bass')).toEqual([{ string: 4, fret: 0 }]);
    expect(bestPositions([P('D2')], 'guitar')).toBeNull(); // below low E
    expect(bestPositions(['E2', 'G#4'].map(P), 'guitar')).not.toBeNull();
    expect(bestPositions(['F2', 'A#4'].map(P), 'guitar')).toBeNull(); // stretch of 5 frets
  });
  it('every assigned fret sounds the written pitch', () => {
    let s = base('guitar');
    let c = at(s);
    for (const p of ['E3', 'G3', 'B3', 'D4', 'F#4', 'A4', 'C5', 'E5']) ({ score: s, cursor: c } = writeNote(s, c, [P(p)], dur('eighth')));
    s = setPartTab(s, s.parts[0].id, true);
    const tuning = getInstrument('guitar').tuning!.map(toMidi);
    const frets = assignFrets(s.parts[0]);
    for (const n of allNotes(s)) {
      const f = frets.get(n.id)![0];
      expect(tuning[6 - f.string] + f.fret).toBe(toMidi(n.pitches[0]));
    }
  });
  it('flags unplayable chords', () => {
    let s = base('guitar');
    s = writeNote(s, at(s), ['F2', 'A#4'].map(P), dur('whole')).score;
    s = setPartTab(s, s.parts[0].id, true);
    expect(validateScore(s).some((i) => i.message.includes('digitación posible'))).toBe(true);
  });
});

/** A score using every Phase 3 feature. */
function rich(): Score {
  let s = createScore({ title: 'Rich', keyFifths: -1, measures: 4, instruments: [{ id: 'violin', name: 'Violin' }] });
  s = addPart(s, 'guitar');
  let c = at(s);
  for (const p of ['A4', 'C5', 'F5', 'E5']) ({ score: s, cursor: c } = writeNote(s, c, [P(p)], dur('quarter')));
  ({ score: s } = writeSpanning(s, at(s, 1), [P('D5')], 3840 + 1920));
  s = setDynamic(s, at(s, 0, 0), 'mp');
  s = setDynamic(s, at(s, 0, 2), 'f');
  s = withChords(s, [[0, 0, 'F'], [0, 1920, 'C7sus4'], [1, 0, 'Dm7'], [2, 0, 'Bb/D'], [3, 0, 'Gm7b5']]);
  s = toggleRepeatStart(toggleRepeatEnd(s, 2), 1);
  const g = s.parts[1].id;
  let gc: Cursor = { partId: g, measureIndex: 0, eventIndex: 0 };
  for (const p of ['F3', 'A3', 'C4', 'F4']) ({ score: s, cursor: gc } = writeNote(s, gc, [P(p)], dur('quarter')));
  // explicit fingering: F3 on the D string, 3rd fret (default would also be D3 fret 3, so use A string 8th fret)
  const first = s.parts[1].measures[0].events[0] as NoteEvent;
  s = { ...s, parts: s.parts.map((p) => (p.id === g ? { ...p, measures: p.measures.map((m, mi) => (mi ? m : { ...m, events: m.events.map((e) => (e.id === first.id ? { ...first, frets: [{ string: 5, fret: 8 }] } : e)) })) } : p)) };
  s = setPartTab(s, g, true);
  return s;
}

const summary = (s: Score) => ({
  chords: (s.chords ?? []).map((c) => [c.measureIndex, c.offset, chordName(c)]),
  repeats: [s.repeatStarts ?? [], s.repeatEnds ?? []],
  parts: s.parts.map((p) => ({
    tab: !!p.tab,
    ev: p.measures.map((m) => m.events.map((e) => (e.kind === 'note' ? [e.pitches.map(toMidi), e.duration, !!e.tieToNext, e.dynamic ?? null, e.frets ?? null] : ['r', e.duration]))),
  })),
});

describe('MusicXML with Phase 3 notation', () => {
  it('round-trips chords, dynamics, repeats, ties and TAB (incl. explicit frets)', () => {
    const s = rich();
    expect(errors(s)).toEqual([]);
    const { score, warnings } = fromMusicXML(toMusicXML(s));
    expect(warnings).toEqual([]);
    expect(summary(score)).toEqual(summary(s));
  });

  it('renders in Verovio: TAB notes, chord symbols, dynamics and repeat barlines', async () => {
    const tk = new VerovioToolkit(await createVerovioModule());
    const s = rich();
    expect(toMusicXML(s)).toContain('<degree>'); // files keep the semantic degree
    tk.loadData(toMusicXML(s, { forEngraving: true }));
    const svg = tk.renderToSVG(1);
    const mei = tk.getMEI();
    for (const n of allNotes(s, 1)) expect(svg).toContain(`id="${n.id}-tab"`);
    expect(mei).toContain('notationtype="tab.guitar"');
    expect(mei).toContain('tab.fret="8" tab.course="5"');
    expect((mei.match(/<harm /g) ?? []).length).toBe(5);
    expect(mei).toContain('>C7sus4<'); // no "(♭7)" appended
    expect((mei.match(/<dynam /g) ?? []).length).toBe(2);
    expect(mei).toMatch(/left="rptstart"/);
    expect(mei).toMatch(/right="rptend"/);
  });
});

function makeMidi(): Uint8Array {
  const m = new Midi();
  m.header.setTempo(100);
  m.header.timeSignatures.push({ ticks: 0, timeSignature: [3, 4] });
  m.header.keySignatures.push({ ticks: 0, key: 'D', scale: 'major' });
  const ppq = m.header.ppq; // 480
  const lead = m.addTrack();
  lead.name = 'Lead';
  lead.instrument.number = 40;
  // slightly human timing: +12 ticks late, chord, and a note crossing the barline
  lead.addNote({ midi: 74, ticks: 12, durationTicks: ppq - 20 });
  lead.addNote({ midi: 78, ticks: ppq, durationTicks: ppq });
  lead.addNote({ midi: 81, ticks: ppq, durationTicks: ppq }); // chord with 78
  lead.addNote({ midi: 73, ticks: ppq * 2, durationTicks: ppq * 2 }); // crosses into m.2
  const bass = m.addTrack();
  bass.name = 'Track 2';
  bass.instrument.number = 0;
  bass.addNote({ midi: 38, ticks: 0, durationTicks: ppq * 3 });
  const drums = m.addTrack();
  drums.channel = 9;
  drums.addNote({ midi: 36, ticks: 0, durationTicks: 100 });
  return patchKeySignature(new Uint8Array(m.toArray()), 2); // work around the @tonejs/midi encoder bug
}

describe('MIDI import (draft)', () => {
  it('our MIDI export writes valid key signatures (regression: @tonejs/midi encoder bug)', () => {
    for (const [fifths, mode, name] of [[2, 'major', 'D'], [-5, 'minor', 'Db'], [0, 'minor', 'C'], [7, 'major', 'C#']] as const) {
      const s = { ...createScore({ title: 'k', keyFifths: fifths, mode, measures: 1, instruments: [{ id: 'violin', name: 'V' }] }) };
      const ks = new Midi(toMidiFile(s)).header.keySignatures[0];
      expect([ks.key, ks.scale]).toEqual([name, mode]);
      expect(fromMidiFile(toMidiFile(writeNote(s, at(s), [P('C5')], dur('whole')).score), 'k').score.keyFifths).toBe(fifths);
    }
  });

  it('quantizes, builds chords and ties, spells in the key, and reports what it guessed', () => {
    const r = fromMidiFile(makeMidi(), 'Draft');
    const s = r.score;
    expect(errors(s)).toEqual([]);
    expect(s.timeSig).toEqual({ beats: 3, beatType: 4 });
    expect(s.keyFifths).toBe(2);
    expect(s.tempoBpm).toBe(100);
    expect(s.parts.map((p) => p.instrumentId)).toEqual(['violin', 'bass']);
    const lead = allNotes(s, 0);
    expect(lead.map((n) => n.pitches.map(pitchName).join('+'))).toEqual(['D5', 'F♯5+A5', 'C♯5', 'C♯5']);
    expect(lead[2].tieToNext).toBe(true);
    const tl = buildTimeline(s).notes.filter((n) => n.partId === s.parts[0].id);
    expect(tl.map((n) => [n.startTick, n.durationTicks])).toEqual([[0, 960], [960, 960], [960, 960], [1920, 1920]]);
    expect(r.warnings[0]).toMatch(/Transcripción borrador/);
    expect(r.warnings.join('\n')).toMatch(/Pista de batería/);
    expect(r.warnings.join('\n')).toMatch(/asignada a Bajo eléctrico por su registro/);
    expect(r.onGridPercent).toBeGreaterThanOrEqual(80);
  });
  it('round-trips our own MIDI export note-for-note', () => {
    const s = rich();
    const back = fromMidiFile(toMidiFile({ ...s, repeatStarts: [], repeatEnds: [] }), 'x').score;
    const a = buildTimeline({ ...s, repeatStarts: [], repeatEnds: [] }).notes.map((n) => [n.midi, n.startTick, n.durationTicks]);
    const b = buildTimeline(back).notes.map((n) => [n.midi, n.startTick, n.durationTicks]);
    expect(b).toEqual(a);
  });
});

describe('arranger', () => {
  const progression = () => withChords(base('violin', 4), [[0, 0, 'C'], [1, 0, 'Am7'], [2, 0, 'F'], [2, 1920, 'G7'], [3, 0, 'C/E']]);

  it('bass styles produce valid, in-range parts that follow the harmony', () => {
    for (const style of ['roots', 'root-fifth', 'eighths', 'walking'] as const) {
      const r = arrangeBass(progression(), style);
      expect(errors(r.score)).toEqual([]);
      expect(validateScore(r.score).filter((i) => i.partId === r.partId)).toEqual([]);
      expect(r.explanation.length).toBeGreaterThan(1);
    }
    const roots = allNotes(arrangeBass(progression(), 'roots').score, 1).map((n) => n.pitches[0].step);
    expect(roots).toEqual(['C', 'A', 'F', 'G', 'E']); // slash chord uses E
  });

  it('walking bass approaches each new chord by a half step', () => {
    const r = arrangeBass(progression(), 'walking');
    const tl = buildTimeline(r.score).notes.filter((n) => n.partId === r.partId);
    // beat 4 of m.1 leads to the A of Am7 on beat 1 of m.2
    const beat4 = tl.find((n) => n.startTick === 2880)!;
    const next = tl.find((n) => n.startTick === 3840)!;
    expect(Math.abs(beat4.midi - next.midi)).toBe(1);
  });

  it('guitar voicings contain the defining tones and are playable', () => {
    for (const txt of ['C', 'Am7', 'G7', 'Fmaj7', 'Bm7b5', 'E7sus4', 'Ebdim7']) {
      const ch = { ...parseChord(txt)!, id: 'x', measureIndex: 0, offset: 0 };
      const vs = guitarVoicings(ch);
      expect(vs.length, txt).toBeGreaterThan(0);
      const tones = chordTones(ch).map((p) => pcName(p));
      for (const v of vs.slice(0, 20)) {
        for (const p of v.pitches) expect(tones).toContain(pcName(p));
        const fretted = v.frets.filter((f) => f.fret > 0).map((f) => f.fret);
        if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(3);
      }
    }
  });

  it('comping produces a TAB guitar part whose frets match the pitches', () => {
    for (const style of ['sustained', 'quarters', 'offbeats'] as const) {
      const r = arrangeComping(progression(), style);
      expect(errors(r.score)).toEqual([]);
      const part = r.score.parts.find((p) => p.id === r.partId)!;
      expect(part.tab).toBe(true);
      const tuning = getInstrument('guitar').tuning!.map(toMidi);
      for (const n of part.measures.flatMap((m) => m.events).filter((e): e is NoteEvent => e.kind === 'note'))
        n.frets!.forEach((f, k) => expect(tuning[6 - f.string] + f.fret).toBe(toMidi(n.pitches[k])));
    }
    // offbeats: nothing sounds on the beat
    const r = arrangeComping(progression(), 'offbeats');
    const starts = buildTimeline(r.score).notes.filter((n) => n.partId === r.partId).map((n) => n.startTick % 960);
    expect(new Set(starts)).toEqual(new Set([480]));
  });

  it('adapts a melody to another instrument by octaves', () => {
    let s = base('violin', 2);
    let c = at(s);
    for (const p of ['E6', 'G6', 'A6', 'C7']) ({ score: s, cursor: c } = writeNote(s, c, [P(p)], dur('quarter')));
    const r = adaptPart(s, s.parts[0].id, 'melodica');
    const notes = allNotes(r.score, 1).map((n) => pitchName(n.pitches[0]));
    expect(notes).toEqual(['E5', 'G5', 'A5', 'C6']);
    expect(r.explanation[0]).toMatch(/4 de 4 notas entran/);
  });

  it('asks for chord symbols when there are none', () => {
    expect(() => arrangeBass(base(), 'roots')).toThrow(/agregá cifrado/);
  });
});
