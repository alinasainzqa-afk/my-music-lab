import { describe, expect, it } from 'vitest';
import { PPQ, dur, measureTicks, restDurations, ticks } from '../src/domain/duration';
import { fromMidi, nearestOctave, parsePitch, pitchName, toMidi } from '../src/domain/pitch';
import { createScore, eventTicks } from '../src/domain/score';
import {
  Cursor,
  EditError,
  addChordPitch,
  addPart,
  changeDuration,
  deleteEvent,
  getEvent,
  setScoreMeta,
  shiftSemitones,
  tieForward,
  writeNote,
  writeRest,
} from '../src/domain/operations';
import { INTERVALS, down, transposePitch, transposeScore } from '../src/domain/transpose';
import { accidentalsForMeasure, beamsForMeasure } from '../src/domain/notation';
import { buildTimeline, ticksToSeconds } from '../src/domain/timeline';
import { validateScore } from '../src/domain/validation';

const P = parsePitch;
const newScore = (o: Partial<Parameters<typeof createScore>[0]> = {}) =>
  createScore({ title: 'T', instruments: [{ id: 'violin', name: 'Violin' }], measures: 2, ...o });
const at = (s: ReturnType<typeof newScore>, mi = 0, ei = 0): Cursor => ({ partId: s.parts[0].id, measureIndex: mi, eventIndex: ei });

function writeSeq(s: ReturnType<typeof newScore>, notes: [string, ReturnType<typeof dur>][]) {
  let c = at(s);
  for (const [p, d] of notes) ({ score: s, cursor: c } = p === 'r' ? writeRest(s, c, d) : writeNote(s, c, [P(p)], d));
  return { s, c };
}

describe('pitch', () => {
  it('maps to MIDI with scientific octaves', () => {
    expect(toMidi(P('C4'))).toBe(60);
    expect(toMidi(P('A4'))).toBe(69);
    expect(toMidi(P('B#3'))).toBe(60);
    expect(toMidi(P('Cb4'))).toBe(59);
    expect(toMidi(P('E1'))).toBe(28);
  });
  it('spells MIDI by key direction', () => {
    expect(pitchName(fromMidi(61, 2))).toBe('C♯4');
    expect(pitchName(fromMidi(61, -3))).toBe('D♭4');
    expect(pitchName(fromMidi(70, -1))).toBe('B♭4');
  });
  it('enters letters at the nearest octave (MuseScore-style)', () => {
    expect(pitchName(nearestOctave('B', 0, P('C5')))).toBe('B4');
    expect(pitchName(nearestOctave('D', 0, P('C5')))).toBe('D5');
    expect(pitchName(nearestOctave('G', 0, P('C5')))).toBe('G4'); // a 4th down beats a 5th up
    expect(pitchName(nearestOctave('F', 0, P('C5')))).toBe('F5'); // a 4th up beats a 5th down
  });
});

describe('duration', () => {
  it('computes ticks incl. dots', () => {
    expect(ticks(dur('quarter'))).toBe(PPQ);
    expect(ticks(dur('half', 1))).toBe(PPQ * 3);
    expect(ticks(dur('eighth', 2))).toBe(PPQ * 0.875);
    expect(ticks(dur('32nd', 2))).toBe(210);
  });
  it('measures follow the time signature', () => {
    expect(measureTicks({ beats: 4, beatType: 4 })).toBe(3840);
    expect(measureTicks({ beats: 3, beatType: 4 })).toBe(2880);
    expect(measureTicks({ beats: 6, beatType: 8 })).toBe(2880);
    expect(measureTicks({ beats: 7, beatType: 8 })).toBe(3360);
  });
  it('fills gaps with beat-aware rests', () => {
    const ts = { beats: 4, beatType: 4 };
    // After a quarter in 4/4: quarter + half (never a dotted half hiding beat 3)
    expect(restDurations(960, 2880, ts).map((d) => d.type)).toEqual(['quarter', 'half']);
    // After an eighth: eighth, quarter, half
    expect(restDurations(480, 3360, ts).map((d) => d.type)).toEqual(['eighth', 'quarter', 'half']);
    // 6/8 after an eighth: two eighths then a dotted quarter
    const six = restDurations(480, 2400, { beats: 6, beatType: 8 });
    expect(six.reduce((a, d) => a + ticks(d), 0)).toBe(2400);
    expect(six.at(-1)).toEqual(dur('quarter', 1));
  });
});

describe('editing keeps measures full', () => {
  it('writes notes in sequence and auto-advances across barlines, extending the score', () => {
    const { s, c } = writeSeq(newScore(), [
      ['C5', dur('half')], ['D5', dur('half')], // m1
      ['E5', dur('whole')], // m2
      ['F5', dur('quarter')], // m3 created automatically
    ]);
    expect(s.parts[0].measures.length).toBe(3);
    expect(c).toEqual({ partId: s.parts[0].id, measureIndex: 2, eventIndex: 1 });
    expect(validateScore(s).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('refills overwritten time with rests', () => {
    let { s } = writeSeq(newScore(), [['C5', dur('whole')]]);
    s = writeNote(s, at(s), [P('G4')], dur('quarter')).score;
    const evs = s.parts[0].measures[0].events;
    expect(evs.map((e) => e.kind)).toEqual(['note', 'rest', 'rest']);
    expect(evs.reduce((a, e) => a + eventTicks(e, s.timeSig), 0)).toBe(3840);
  });

  it('rejects a value longer than the remaining measure', () => {
    const { s, c } = writeSeq(newScore(), [['C5', dur('half', 1)]]);
    expect(() => writeNote(s, c, [P('D5')], dur('half'))).toThrow(EditError);
  });

  it('builds chords sorted low→high without duplicates', () => {
    let { s } = writeSeq(newScore(), [['E5', dur('quarter')]]);
    s = addChordPitch(s, at(s), P('C5'));
    s = addChordPitch(s, at(s), P('G5'));
    s = addChordPitch(s, at(s), P('C5'));
    const e = getEvent(s, at(s));
    expect(e?.kind === 'note' && e.pitches.map(pitchName)).toEqual(['C5', 'E5', 'G5']);
  });

  it('delete turns a note into a rest; an all-rest measure collapses to a measure rest', () => {
    let { s } = writeSeq(newScore(), [['C5', dur('quarter')]]);
    s = deleteEvent(s, at(s));
    expect(s.parts[0].measures[0].events).toHaveLength(1);
    expect(s.parts[0].measures[0].events[0]).toMatchObject({ kind: 'rest', measureRest: true });
  });

  it('changing duration keeps pitch and keeps the measure full', () => {
    let { s } = writeSeq(newScore(), [['C5', dur('quarter')], ['D5', dur('quarter')]]);
    s = changeDuration(s, at(s), dur('half')).score;
    const evs = s.parts[0].measures[0].events;
    expect(evs[0]).toMatchObject({ kind: 'note', duration: dur('half') });
    expect(evs[1].kind).toBe('rest'); // D5 was overwritten
    expect(validateScore(s).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('shifts chromatically with key-aware spelling', () => {
    let { s } = writeSeq(newScore({ keyFifths: -2 }), [['A4', dur('quarter')]]);
    s = shiftSemitones(s, at(s), 1);
    const e = getEvent(s, at(s));
    expect(e?.kind === 'note' && pitchName(e.pitches[0])).toBe('B♭4');
  });

  it('ties across the barline and plays as one note', () => {
    let { s } = writeSeq(newScore(), [['C5', dur('half', 1)], ['G4', dur('quarter')]]);
    const c = at(s, 0, 1);
    s = tieForward(s, c, dur('half')).score;
    const tl = buildTimeline(s);
    const g = tl.notes.filter((n) => n.midi === 67);
    expect(g).toHaveLength(1);
    expect(g[0].durationTicks).toBe(960 + 1920);
    expect(validateScore(s).filter((i) => i.message.includes('tie'))).toEqual([]);
  });

  it('refuses a meter change once notes exist', () => {
    const { s } = writeSeq(newScore(), [['C5', dur('quarter')]]);
    expect(() => setScoreMeta(s, { timeSig: { beats: 3, beatType: 4 } })).toThrow(EditError);
    const empty = setScoreMeta(newScore(), { timeSig: { beats: 3, beatType: 4 } });
    expect(validateScore(empty).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('new parts get the same measure count', () => {
    let { s } = writeSeq(newScore(), [['C5', dur('whole')], ['C5', dur('whole')], ['C5', dur('whole')]]);
    s = addPart(s, 'bass');
    expect(s.parts[1].measures.length).toBe(s.parts[0].measures.length);
    expect(s.parts[1].name).toBe('Bajo eléctrico');
  });
});

describe('transposition', () => {
  it('keeps correct spelling', () => {
    expect(pitchName(transposePitch(P('F#4'), INTERVALS.M3))).toBe('A♯4');
    expect(pitchName(transposePitch(P('E4'), INTERVALS.m3))).toBe('G4');
    expect(pitchName(transposePitch(P('B4'), INTERVALS.M2))).toBe('C♯5');
    expect(pitchName(transposePitch(P('C4'), down(INTERVALS.m2)))).toBe('B3');
    expect(pitchName(transposePitch(P('Eb4'), INTERVALS.A4))).toBe('A4');
  });
  it('moves the key signature and respells keys beyond 7 accidentals', () => {
    const { s } = writeSeq(newScore({ keyFifths: 2 }), [['D5', dur('quarter')], ['F#5', dur('quarter')]]);
    const up = transposeScore(s, INTERVALS.M2).score; // D → E major
    expect(up.keyFifths).toBe(4);
    const e = up.parts[0].measures[0].events[1];
    expect(e.kind === 'note' && pitchName(e.pitches[0])).toBe('G♯5');
    // C# major (7♯) up a semitone spelled as A1 would be C## (impossible) → respelled as D major
    const cs = createScore({ title: 'x', keyFifths: 7, instruments: [{ id: 'violin', name: 'V' }] });
    const r = transposeScore(cs, { steps: 0, semitones: 1 });
    expect(r.score.keyFifths).toBe(2);
    expect(r.used).toEqual(INTERVALS.m2);
  });
  it('preserves rhythm and MIDI interval exactly', () => {
    const { s } = writeSeq(newScore(), [['C5', dur('eighth')], ['E5', dur('eighth', 1)], ['G4', dur('16th')]]);
    const t = transposeScore(s, down(INTERVALS.P5)).score;
    const a = buildTimeline(s).notes;
    const b = buildTimeline(t).notes;
    expect(b.map((n) => n.midi)).toEqual(a.map((n) => n.midi - 7));
    expect(b.map((n) => [n.startTick, n.durationTicks])).toEqual(a.map((n) => [n.startTick, n.durationTicks]));
  });
});

describe('notation helpers', () => {
  it('prints accidentals per measure with courtesy-free standard rules', () => {
    const { s } = writeSeq(newScore({ keyFifths: 1 }), [
      ['F#5', dur('quarter')], // in key: no sign
      ['F5', dur('quarter')], // natural
      ['F5', dur('quarter')], // already natural: none
      ['F#5', dur('quarter')], // sharp again
    ]);
    const m = s.parts[0].measures[0];
    const acc = accidentalsForMeasure(m, 1);
    expect(m.events.map((e) => acc.get(e.id)?.[0] ?? null)).toEqual([null, 'natural', null, 'sharp']);
  });
  it('beams eighths by beat and breaks on rests', () => {
    const { s } = writeSeq(newScore(), [
      ['C5', dur('eighth')], ['D5', dur('eighth')], // beat 1 beamed
      ['E5', dur('eighth')], ['r', dur('eighth')], // beat 2: rest breaks
      ['F5', dur('16th')], ['G5', dur('16th')], ['A5', dur('eighth')], // beat 3
    ]);
    const m = s.parts[0].measures[0];
    const b = beamsForMeasure(m, s.timeSig);
    const ev = m.events;
    expect(b.get(ev[0].id)).toEqual(['begin']);
    expect(b.get(ev[1].id)).toEqual(['end']);
    expect(b.has(ev[2].id)).toBe(false);
    expect(b.get(ev[4].id)).toEqual(['begin', 'begin']);
    expect(b.get(ev[5].id)).toEqual(['continue', 'end']);
    expect(b.get(ev[6].id)).toEqual(['end']);
  });
});

describe('timeline', () => {
  it('matches the written score and tempo', () => {
    const { s } = writeSeq(newScore({ tempoBpm: 120 }), [['C5', dur('quarter')], ['r', dur('quarter')], ['E5', dur('half')]]);
    const tl = buildTimeline(s);
    expect(tl.notes.map((n) => [n.midi, n.startTick, n.durationTicks])).toEqual([
      [72, 0, 960],
      [76, 1920, 1920],
    ]);
    expect(ticksToSeconds(1920, 120)).toBe(1);
    expect(tl.totalTicks).toBe(2 * 3840);
  });
});

describe('validation', () => {
  it('warns about notes outside the instrument range', () => {
    const { s } = writeSeq(newScore(), [['C3', dur('quarter')]]);
    const w = validateScore(s).filter((i) => i.level === 'warning');
    expect(w[0].message).toMatch(/Do3 está fuera del registro de violín/);
  });
  it('detects corrupted measures', () => {
    const s = newScore();
    s.parts[0].measures[0].events = [];
    expect(validateScore(s).some((i) => i.level === 'error')).toBe(true);
  });
});
