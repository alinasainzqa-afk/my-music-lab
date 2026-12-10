import 'fake-indexeddb/auto';
import { Midi } from '@tonejs/midi';
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import { beforeAll, describe, expect, it } from 'vitest';
import { dur } from '../src/domain/duration';
import { Cursor, addChordPitch, addPart, tieForward, toggleArticulation, writeNote, writeRest } from '../src/domain/operations';
import { parsePitch, toMidi } from '../src/domain/pitch';
import { Score, createScore } from '../src/domain/score';
import { buildTimeline } from '../src/domain/timeline';
import { validateScore } from '../src/domain/validation';
import { toMidiFile } from '../src/io/midi-export';
import { toMusicXML } from '../src/io/musicxml-export';
import { fromMusicXML } from '../src/io/musicxml-import';
import { MusicLabDB, ProjectRepository } from '../src/persistence/db';

/** "Ode to Joy" opening, violin + a bass line, with a chord, a tie, a dotted note and accidentals. */
function sample(): Score {
  let s = createScore({ title: 'Ode & "Joy"', composer: 'L. v. Beethoven', tempoBpm: 108, keyFifths: 2, instruments: [{ id: 'violin', name: 'Violin' }], measures: 4 });
  s = addPart(s, 'bass');
  const v = s.parts[0].id;
  const b = s.parts[1].id;
  let c: Cursor = { partId: v, measureIndex: 0, eventIndex: 0 };
  const seq: [string, ReturnType<typeof dur>][] = [
    ['F#5', dur('quarter')], ['F#5', dur('quarter')], ['G5', dur('quarter')], ['A5', dur('quarter')],
    ['A5', dur('quarter')], ['G5', dur('quarter')], ['F#5', dur('quarter')], ['E5', dur('quarter')],
    ['D5', dur('quarter')], ['D5', dur('quarter')], ['E5', dur('quarter')], ['F#5', dur('quarter')],
    ['F#5', dur('quarter', 1)], ['E5', dur('eighth')],
  ];
  for (const [p, d] of seq) ({ score: s, cursor: c } = writeNote(s, c, [parsePitch(p)], d));
  // tie E5 into a half note, then a G natural... C natural (accidental vs key)
  const tieFrom: Cursor = { partId: v, measureIndex: 3, eventIndex: 1 };
  ({ score: s, cursor: c } = tieForward(s, tieFrom, dur('quarter')));
  ({ score: s, cursor: c } = writeNote(s, c, [parsePitch('C5')], dur('quarter')));
  s = addChordPitch(s, { partId: v, measureIndex: 0, eventIndex: 0 }, parsePitch('A4'));
  s = toggleArticulation(s, { partId: v, measureIndex: 0, eventIndex: 1 }, 'staccato');
  let cb: Cursor = { partId: b, measureIndex: 0, eventIndex: 0 };
  for (const p of ['D2', 'A1', 'B1', 'F#2']) ({ score: s, cursor: cb } = writeNote(s, cb, [parsePitch(p)], dur('whole')));
  ({ score: s } = writeRest(s, { partId: b, measureIndex: 3, eventIndex: 0 }, dur('half')));
  return s;
}

const summary = (s: Score) =>
  s.parts.map((p) => ({
    instrument: p.instrumentId,
    measures: p.measures.map((m) =>
      m.events.map((e) => (e.kind === 'note' ? { n: e.pitches.map(toMidi), d: e.duration, t: !!e.tieToNext, a: e.articulations ?? [] } : { r: e.measureRest ? 'M' : e.duration })),
    ),
  }));

describe('MusicXML', () => {
  it('the sample is a valid score', () => {
    expect(validateScore(sample()).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('round-trips without losing musical information', () => {
    const s = sample();
    const { score, warnings } = fromMusicXML(toMusicXML(s));
    expect(warnings).toEqual([]);
    expect(score.title).toBe(s.title);
    expect(score.composer).toBe(s.composer);
    expect(score.tempoBpm).toBe(108);
    expect(score.keyFifths).toBe(2);
    expect(score.timeSig).toEqual(s.timeSig);
    expect(summary(score)).toEqual(summary(s));
    expect(buildTimeline(score).notes.map((n) => [n.midi, n.startTick, n.durationTicks])).toEqual(
      buildTimeline(s).notes.map((n) => [n.midi, n.startTick, n.durationTicks]),
    );
  });

  it('escapes text and writes the expected notation details', () => {
    const xml = toMusicXML(sample());
    expect(xml).toContain('<work-title>Ode &amp; &quot;Joy&quot;</work-title>');
    expect(xml).toContain('<clef><sign>F</sign><line>4</line><clef-octave-change>-1</clef-octave-change></clef>');
    expect(xml).toContain('<accidental>natural</accidental>'); // C natural in D major
    expect(xml).toContain('<tie type="start"/>');
    expect(xml).toContain('<staccato/>');
  });

  it('imports foreign MusicXML with voices and pickups, reporting what it simplified', () => {
    const xml = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
      <part id="P1"><measure number="0"><attributes><divisions>2</divisions><key><fifths>-1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note></measure>
      <measure number="1"><note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>half</type><dot/></note>
      <backup><duration>6</duration></backup><note><pitch><step>D</step><octave>4</octave></pitch><duration>6</duration><voice>2</voice><type>half</type><dot/></note></measure></part></score-partwise>`;
    const { score, warnings } = fromMusicXML(xml);
    expect(score.keyFifths).toBe(-1);
    expect(score.timeSig).toEqual({ beats: 3, beatType: 4 });
    expect(validateScore(score).filter((i) => i.level === 'error')).toEqual([]);
    expect(warnings.join('\n')).toMatch(/anacrusa/);
    expect(warnings.join('\n')).toMatch(/voz 1/);
    expect(warnings.join('\n')).toMatch(/asignada a Violín/);
  });
});

describe('Verovio renders our MusicXML', () => {
  let tk: VerovioToolkit;
  beforeAll(async () => {
    tk = new VerovioToolkit(await createVerovioModule());
    tk.setOptions({ adjustPageHeight: true });
  });

  it('loads, renders SVG, and keeps every event id selectable', () => {
    const s = sample();
    expect(tk.loadData(toMusicXML(s))).toBeTruthy();
    let svg = '';
    for (let p = 1; p <= tk.getPageCount(); p++) svg += tk.renderToSVG(p);
    const ids = s.parts.flatMap((p) => p.measures.flatMap((m) => m.events.map((e) => e.id)));
    for (const id of ids) expect(svg, id).toContain(`id="${id}"`);
    // Notes in the SVG = noteheads we wrote (chord has 2 pitches)
    const written = s.parts.flatMap((p) => p.measures.flatMap((m) => m.events)).reduce((a, e) => a + (e.kind === 'note' ? e.pitches.length : 0), 0);
    expect((svg.match(/class="note"/g) ?? []).length).toBe(written);
  });
});

describe('MIDI', () => {
  it('contains exactly the timeline notes, per part, at the right tempo', () => {
    const s = sample();
    const midi = new Midi(toMidiFile(s));
    expect(Math.round(midi.header.tempos[0].bpm)).toBe(108);
    expect(midi.tracks).toHaveLength(2);
    const tl = buildTimeline(s);
    s.parts.forEach((p, i) => {
      const expected = tl.notes.filter((n) => n.partId === p.id).map((n) => [n.midi, n.startTick / 2, n.durationTicks / 2]);
      const got = midi.tracks[i].notes.map((n) => [n.midi, n.ticks, n.durationTicks]);
      expect(got).toEqual(expected);
    });
    expect(midi.tracks[0].instrument.number).toBe(40); // violin
    expect(midi.tracks[1].instrument.number).toBe(33); // electric bass (finger)
  });
});

describe('persistence', () => {
  it('saves, reloads, versions and backs up a project', async () => {
    const repo = new ProjectRepository(new MusicLabDB(`test-${Math.random()}`));
    const p = await repo.create({ score: sample(), genre: 'Classical' });
    const v = await repo.saveVersion(p.id, 'violin + bass', p.score);
    const loaded = await repo.get(p.id);
    expect(summary(loaded!.score)).toEqual(summary(p.score));
    expect((await repo.listVersions(p.id)).map((x) => x.id)).toEqual([v.id]);

    const backup = JSON.parse(JSON.stringify(await repo.exportBackup()));
    const other = new ProjectRepository(new MusicLabDB(`test-${Math.random()}`));
    expect(await other.importBackup(backup)).toEqual({ projects: 1, versions: 1 });
    expect(summary((await other.get(p.id))!.score)).toEqual(summary(p.score));

    await repo.remove(p.id);
    expect(await repo.list()).toEqual([]);
    expect(await repo.listVersions(p.id)).toEqual([]);
  });

  it('refuses to save a corrupted score', async () => {
    const repo = new ProjectRepository(new MusicLabDB(`test-${Math.random()}`));
    const p = await repo.create({ score: sample() });
    p.score.parts[0].measures[0].events.pop();
    await expect(repo.save(p)).rejects.toThrow(/inválida/);
  });
});
