import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { HoldDetector, detectPitch } from '../src/engine/pitch-detect';
import { CONCEPTS, conceptById } from '../src/learning/concepts';
import {
  CHORD_DEFS, DEGREE_DEFS, DRILLS, DrillKind, INTERVAL_DEFS, centsOff, check, generate, mulberry32, pickItem, readingMusicXML, scaleMidi, updateProgress,
} from '../src/learning/drills';
import { Evidence, WEIGHT, conceptStates, recommendations, seedEvidence } from '../src/learning/skills';
import { LearningRepository, MusicLabDB, ProjectRepository } from '../src/persistence/db';
import { fromMidi } from '../src/domain/pitch';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 8);
let n = 0;
const id = () => `e${n++}`;
const stateOf = (ev: Evidence[], cid: string, now = NOW) => conceptStates(ev, now).find((s) => s.concept.id === cid)!;
const answers = (conceptId: string, scores: number[], at = NOW, drill: DrillKind = 'interval'): Evidence[] =>
  scores.map((score, i) => ({ id: id(), conceptId, dimension: 'recognition', score, weight: WEIGHT.exercise, at: at - i * 60_000, source: 'exercise', drill, item: 'x' }));

describe('skill model', () => {
  it('the brief seeds a returning musician, not a beginner', () => {
    const ev = seedEvidence(NOW, id);
    expect(stateOf(ev, 'read.treble').status).toBe('refresh');
    expect(stateOf(ev, 'inst.violin').status).toBe('refresh');
    expect(stateOf(ev, 'ch.triads').status).toBe('refresh');
    expect(stateOf(ev, 'h.progressions').status).toBe('theory-only');
    expect(stateOf(ev, 'int.tritone').status).toBe('new');
    expect(stateOf(ev, 'inst.guitar').status).toBe('refresh'); // "fair" three years ago is still something to refresh
    expect(stateOf(ev, 'read.bass').status).toBe('new');
  });

  it('recent evidence makes a skill solid, and old evidence fades to "refresh"', () => {
    const ev = [...seedEvidence(NOW, id), ...answers('int.perfect', Array(12).fill(1))];
    const s = stateOf(ev, 'int.perfect');
    expect(s.status).toBe('solid');
    expect(s.dims.recognition.level).toBeGreaterThan(0.95); // the 3-year-old self-report no longer dominates
    expect(stateOf(ev, 'int.perfect', NOW + 400 * DAY).status).toBe('refresh');
    expect(stateOf(ev, 'int.perfect', NOW + 400 * DAY).dims.recognition.level).toBeCloseTo(s.dims.recognition.level!, 5); // level unchanged, only confidence
  });

  it('a few answers are not enough to call it solid; poor results stay "developing"', () => {
    expect(stateOf(answers('int.tritone', [1, 1]), 'int.tritone').status).toBe('refresh'); // strong but thin evidence
    expect(stateOf(answers('int.tritone', [0, 1, 0, 0, 1, 0]), 'int.tritone').status).toBe('developing');
  });

  it('reading a lesson only moves familiarity', () => {
    const ev: Evidence[] = [{ id: id(), conceptId: 'th.modes', dimension: 'familiarity', score: 1, weight: WEIGHT.lesson, at: NOW, source: 'lesson' }];
    const s = stateOf(ev, 'th.modes');
    expect(s.dims.familiarity.level).toBe(1);
    expect(s.dims.theory.level).toBeNull();
    expect(s.dims.recognition.level).toBeNull();
    expect(s.status).toBe('developing');
  });

  it('recommendations explain themselves and put struggles first', () => {
    const ev = [...seedEvidence(NOW, id), ...answers('int.sixths', [0, 0, 1, 0, 1, 0, 0, 1])];
    const r = recommendations(ev, NOW);
    expect(r[0].concept.id).toBe('int.sixths');
    expect(r[0].reason).toMatch(/5 de tus últimas 8/);
    expect(r.every((x) => x.reason.length > 20 && x.drill)).toBe(true);
    expect(r.some((x) => /hace 3 años/.test(x.reason))).toBe(true);
    // one card per drill and reason: the stale interval groups are merged
    const stale = r.find((x) => x.drill === 'interval' && x.priority === 2)!;
    expect(stale.also.length).toBeGreaterThan(0);
    expect(r.filter((x) => x.drill === 'interval' && x.priority === 2)).toHaveLength(1);
  });

  it('every concept refers to real drills and prerequisites', () => {
    const kinds = new Set(DRILLS.map((d) => d.kind));
    for (const c of CONCEPTS) {
      c.drills.forEach((d) => expect(kinds.has(d)).toBe(true));
      (c.requires ?? []).forEach((r) => expect(conceptById(r), `${c.id} requires ${r}`).toBeTruthy());
    }
  });
});

const ALL: DrillKind[] = ['interval', 'chord', 'degree', 'progression', 'dictation', 'reading', 'sing'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

describe('drills', () => {
  it('every drill at every level produces answerable questions whose correct answer scores 1', () => {
    const rng = mulberry32(7);
    for (const kind of ALL)
      DRILLS.find((d) => d.kind === kind)!.levels.forEach((_, i) => {
        for (let k = 0; k < 40; k++) {
          const q = generate(kind, i + 1, rng);
          expect(conceptById(q.conceptId), q.conceptId).toBeTruthy();
          if (q.options) expect(q.options.map((o) => o.id)).toContain(q.answer);
          expect(check(q, q.answer).score, `${kind} L${i + 1}`).toBe(1);
          for (const c of q.cues)
            for (const m of c.midis) {
              expect(m).toBeGreaterThanOrEqual(21);
              expect(m).toBeLessThanOrEqual(108);
            }
        }
      });
  });

  it('intervals sound the stated number of semitones', () => {
    const rng = mulberry32(1);
    for (let k = 0; k < 200; k++) {
      const q = generate('interval', 4, rng);
      const notes = q.cues.flatMap((c) => c.midis);
      expect(Math.abs(notes[1] - notes[0])).toBe(INTERVAL_DEFS.find((d) => d.id === q.answer)!.semis);
      if (q.prompt.includes('descending')) expect(notes[1]).toBeLessThan(notes[0]);
    }
  });

  it('chords contain exactly the quality’s pitch classes (inversions included)', () => {
    const rng = mulberry32(2);
    for (let k = 0; k < 200; k++) {
      const q = generate('chord', 4, rng);
      const def = CHORD_DEFS.find((d) => d.id === q.answer)!;
      const notes = q.cues[0].midis;
      const root = q.ref!.root;
      expect(new Set(notes.map((m) => (m - root + 120) % 12))).toEqual(new Set(def.semis.map((s) => s % 12)));
    }
  });

  it('scale degrees: cadence in the key, last note at the stated degree', () => {
    const rng = mulberry32(3);
    for (let k = 0; k < 100; k++) {
      const q = generate('degree', 3, rng);
      const T = q.dictation!.tonic;
      const target = q.cues.at(-1)!.midis[0];
      expect(target - T).toBe(DEGREE_DEFS.find((d) => d.id === q.answer)!.semis);
      // first and last cadence chords are tonic triads
      for (const c of [q.cues[0], q.cues[3]]) expect(new Set(c.midis.map((m) => (m - T + 120) % 12))).toEqual(new Set([0, 4, 7]));
      // the V7 has the leading tone and the 7th (the tritone)
      expect(q.cues[2].midis.map((m) => (m - T + 120) % 12)).toEqual(expect.arrayContaining([11, 5, 7]));
    }
  });

  it('progressions: bass and chord tones match the numerals', () => {
    const rng = mulberry32(4);
    const want: Record<string, number[]> = { I: [0, 4, 7], ii: [2, 5, 9], iii: [4, 7, 11], IV: [5, 9, 0], V: [7, 11, 2], vi: [9, 0, 4], V7: [7, 11, 5] };
    for (let k = 0; k < 100; k++) {
      const q = generate('progression', 3, rng);
      const T = q.dictation!.tonic;
      q.answer.split('-').forEach((numeral, i) => {
        const [bass, ...upper] = q.cues[i].midis;
        expect((bass - T + 120) % 12).toBe(want[numeral][0]);
        expect(new Set(upper.map((m) => (m - T + 120) % 12))).toEqual(new Set(want[numeral]));
      });
    }
    const q = generate('progression', 1, mulberry32(9));
    const wrong = q.answer.split('-').map((x, i) => (i === 3 ? (x === 'IV' ? 'V' : 'IV') : x)).join('-');
    expect(check(q, wrong).score).toBeCloseTo(2 / 3);
  });

  it('dictation stays in the key and within the level’s leaps', () => {
    const rng = mulberry32(5);
    for (const [level, leap] of [[1, 1], [2, 2], [3, 4]]) {
      for (let k = 0; k < 60; k++) {
        const q = generate('dictation', level, rng);
        const T = q.dictation!.tonic;
        const notes = q.answer.split(',').map(Number);
        notes.forEach((m) => expect(MAJOR).toContain((m - T + 120) % 12));
        const idx = (m: number) => [...Array(30)].map((_, j) => j - 10).find((j) => scaleMidi(T, j) === m)!;
        for (let i = 1; i < notes.length; i++) expect(Math.abs(idx(notes[i]) - idx(notes[i - 1]))).toBeLessThanOrEqual(leap);
      }
    }
  });

  it('note reading: naturals in range, answer is the letter, MusicXML shows the right note', () => {
    const rng = mulberry32(6);
    for (let k = 0; k < 100; k++) {
      const q = generate('reading', 2, rng, [], { clefs: 'bass', voiceRange: 'mid' });
      expect(q.reading!.clef).toBe('bass');
      expect(q.reading!.midi).toBeGreaterThanOrEqual(36);
      expect(q.reading!.midi).toBeLessThanOrEqual(64);
      const p = fromMidi(q.reading!.midi, 0);
      expect(p.alter).toBe(0);
      expect(q.answer).toBe(p.step);
      expect(q.item).toBe(`bass:${p.step}${p.octave}`); // stable key across UI languages
      expect(check(q, p.step).givenLabel).toBe(q.options!.find((o) => o.id === p.step)!.label);
      expect(readingMusicXML('bass', q.reading!.midi)).toContain(`<step>${p.step}</step><octave>${p.octave}</octave>`);
    }
  });

  it('singing: cents folded to the nearest octave, scored by tolerance', () => {
    expect(centsOff(69.1, 69)).toBe(10);
    expect(centsOff(57.2, 69)).toBe(20); // an octave low, 20 cents sharp
    expect(centsOff(68.6, 69)).toBe(-40);
    const q = generate('sing', 1, mulberry32(8));
    const t = q.sing!.target;
    expect(check(q, String(t + 0.2)).score).toBe(1);
    expect(check(q, String(t - 0.4)).score).toBe(0.5);
    expect(check(q, String(t + 1)).score).toBe(0);
    expect(check(q, 'NaN').explanation).toMatch(/No se detectó una altura estable/);
  });

  it('wrong answers explain the difference and let you hear your answer', () => {
    const q = generate('interval', 1, mulberry32(10));
    const wrong = q.options!.find((o) => o.id !== q.answer)!.id;
    const r = check(q, wrong);
    expect(r.score).toBe(0);
    expect(r.explanation).toMatch(/semitonos/);
    const heard = r.compareCues!.flatMap((c) => c.midis);
    expect(Math.abs(heard[1] - heard[0])).toBe(INTERVAL_DEFS.find((d) => d.id === wrong)!.semis);
  });
});

describe('adaptivity', () => {
  it('levels go up after consistent success and down after consistent trouble', () => {
    let p = { kind: 'interval' as DrillKind, level: 1, recent: [] as number[] };
    for (let i = 0; i < 9; i++) p = updateProgress(p, 1).progress;
    expect(p.level).toBe(1);
    const up = updateProgress(p, 1);
    expect(up).toMatchObject({ change: 'up', progress: { level: 2, recent: [] } });
    p = up.progress;
    for (let i = 0; i < 7; i++) p = updateProgress(p, 0).progress;
    const down = updateProgress(p, 0);
    expect(down).toMatchObject({ change: 'down', progress: { level: 1 } });
    // the top level does not overflow
    let top = { kind: 'progression' as DrillKind, level: 3, recent: [] as number[] };
    for (let i = 0; i < 20; i++) top = updateProgress(top, 1).progress;
    expect(top.level).toBe(3);
  });

  it('items you get wrong come back more often', () => {
    const history = [...answers('int.thirds', Array(10).fill(0)).map((e) => ({ ...e, item: 'm3' })), ...answers('int.thirds', Array(10).fill(1)).map((e) => ({ ...e, item: 'M3' }))];
    const rng = mulberry32(11);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 2000; i++) {
      const x = pickItem(rng, ['m3', 'M3'], history);
      counts[x] = (counts[x] ?? 0) + 1;
    }
    expect(counts.m3 / counts.M3).toBeGreaterThan(3); // weights 4 vs 1
  });
});

function tone(freq: number, sr: number, n: number, harmonics = [1], noise = 0): Float32Array {
  const rng = mulberry32(42);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    harmonics.forEach((a, h) => (v += a * Math.sin((2 * Math.PI * freq * (h + 1) * i) / sr)));
    b[i] = 0.3 * v + noise * (rng() * 2 - 1);
  }
  return b;
}

describe('pitch detection (YIN)', () => {
  it('finds the fundamental of pure and voice-like tones within a few cents', () => {
    for (const [f, h] of [[440, [1]], [196, [1]], [220, [1, 0.6, 0.4, 0.3, 0.2]], [130.81, [0.4, 1, 0.5, 0.3]], [659.26, [1, 0.3]]] as [number, number[]][]) {
      const r = detectPitch(tone(f, 44100, 2048, h, 0.02), 44100)!;
      expect(r, `${f} Hz`).not.toBeNull();
      expect(Math.abs(1200 * Math.log2(r.frequency / f)), `${f} Hz`).toBeLessThan(5);
    }
  });
  it('ignores silence and noise', () => {
    expect(detectPitch(new Float32Array(2048), 44100)).toBeNull();
    const noise = tone(1, 44100, 2048, [0], 0.5);
    const r = detectPitch(noise, 44100);
    expect(r === null || r.clarity < 0.8).toBe(true);
  });
  it('reports a held note only after it is stable', () => {
    const h = new HoldDetector(900);
    const reading = (midi: number) => ({ frequency: 440, midi, clarity: 0.95 });
    expect(h.push(0, reading(60.1))).toBeNull();
    expect(h.push(500, reading(60.05))).toBeNull();
    expect(h.push(950, reading(60.0))).toBeCloseTo(60.05, 1);
    expect(h.push(1000, reading(62))).toBeNull(); // jumped: starts over
  });
});

describe('learning persistence', () => {
  it('seeds the profile once, edits self-reports, and backs everything up', async () => {
    const db = new MusicLabDB(`learn-${Math.random()}`);
    const repo = new LearningRepository(db);
    const p = await repo.profile(NOW);
    expect(p.seededAt).toBe(NOW);
    const seeded = (await repo.allEvidence()).length;
    expect(seeded).toBeGreaterThan(10);
    await repo.profile(NOW + DAY); // second call does not reseed
    expect((await repo.allEvidence()).length).toBe(seeded);

    await repo.setSelfReport('read.treble', 'execution', 0.5, NOW);
    const treble = (await repo.allEvidence()).filter((e) => e.conceptId === 'read.treble');
    expect(treble).toHaveLength(1);
    expect(treble[0].score).toBe(0.5);

    await repo.addEvidence({ conceptId: 'int.thirds', dimension: 'recognition', score: 1, weight: WEIGHT.exercise, at: NOW, source: 'exercise', drill: 'interval', item: 'M3' });
    await repo.saveProgress({ kind: 'interval', level: 2, recent: [1] });

    const backup = await new ProjectRepository(db).exportBackup();
    expect(backup.version).toBe(4); // v3 (Phase 5) still carries the learning data
    const db2 = new MusicLabDB(`learn-${Math.random()}`);
    await new ProjectRepository(db2).importBackup(JSON.parse(JSON.stringify(backup)));
    const repo2 = new LearningRepository(db2);
    expect((await repo2.allEvidence()).length).toBe(seeded + 1 - 0);
    expect((await repo2.progress('interval')).level).toBe(2);
    expect((await repo2.profile()).seededAt).toBe(NOW);
  });

  it('seeds exactly once when several screens load the profile at the same time', async () => {
    const db = new MusicLabDB(`learn-${Math.random()}`);
    // two repositories on one database = two screens racing on first launch
    await Promise.all([new LearningRepository(db).profile(NOW), new LearningRepository(db).profile(NOW), new LearningRepository(db).profile(NOW)]);
    const ev = await new LearningRepository(db).allEvidence();
    expect(ev).toHaveLength(seedEvidence(NOW, id).length);
  });

  it('still imports version-1 backups', async () => {
    const db = new MusicLabDB(`learn-${Math.random()}`);
    await expect(new ProjectRepository(db).importBackup({ format: 'my-music-lab-backup', version: 1, exportedAt: '', projects: [], versions: [] })).resolves.toEqual({ projects: 0, versions: 0 });
  });
});
