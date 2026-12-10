import { describe, expect, it } from 'vitest';
import { chordTones, parseChord, pcSemitone } from '../src/domain/chords';
import { PPQ } from '../src/domain/duration';
import { Key, transposeProgression } from '../src/domain/harmony';
import { BackingTrack, STYLES, STYLE_IDS, StyleId, defaultProgression, renderBacking, voicing } from '../src/improv/styles';

const Q = PPQ, E = PPQ / 2, BAR = 4 * PPQ;
const pc = (m: number) => ((m % 12) + 12) % 12;
const chordAt = (t: BackingTrack, prog: ReturnType<typeof defaultProgression>, i: number) => parseChord(prog.chords[i].symbol)!;
const keys: Key[] = [{ tonic: { step: 'E', alter: -1 }, mode: 'major' }, { tonic: { step: 'F', alter: 1 }, mode: 'minor' }];

function cases(): [StyleId, ReturnType<typeof defaultProgression>][] {
  const out: [StyleId, ReturnType<typeof defaultProgression>][] = [];
  for (const id of STYLE_IDS) {
    const p = defaultProgression(id);
    out.push([id, p]);
    for (const k of keys) out.push([id, transposeProgression(p, { tonic: k.tonic, mode: p.key.mode })]);
  }
  return out;
}

describe('default progressions', () => {
  it('blues is a 12-bar with quick change and turnaround', () => {
    const p = defaultProgression('blues-shuffle');
    expect(p.chords.reduce((a, c) => a + c.beats, 0)).toBe(48);
    expect(p.chords.map((c) => c.symbol)).toEqual(['A7', 'D7', 'A7', 'D7', 'A7', 'E7', 'D7', 'A7', 'E7']);
  });
  it('every style has a loop of whole bars and a tempo range containing its default', () => {
    for (const id of STYLE_IDS) {
      const s = STYLES[id];
      expect(s.tempo.default).toBeGreaterThanOrEqual(s.tempo.min);
      expect(s.tempo.default).toBeLessThanOrEqual(s.tempo.max);
      const t = renderBacking(id, defaultProgression(id));
      expect(t.totalTicks % BAR).toBe(0);
      expect(s.explanation.length).toBeGreaterThan(2);
    }
  });
});

describe.each(cases())('%s backing', (id, prog) => {
  const t = renderBacking(id, prog);
  it('all notes sit inside the loop and have the right payload', () => {
    expect(t.notes.length).toBeGreaterThan(0);
    for (const n of t.notes) {
      expect(n.tick).toBeGreaterThanOrEqual(0);
      expect(n.tick).toBeLessThan(t.totalTicks);
      expect(n.dur).toBeGreaterThan(0);
      if (n.part === 'drums') expect(n.drum).toBeTruthy();
      else expect(n.midis?.length).toBeGreaterThan(0);
      expect(n.velocity).toBeGreaterThan(0);
      expect(n.velocity).toBeLessThanOrEqual(1);
    }
  });
  it('bass stays in the electric bass range and every note has a stated, correct role', () => {
    const bass = t.notes.filter((n) => n.part === 'bass');
    expect(bass.length).toBeGreaterThan(0);
    for (const n of bass) {
      const m = n.midis![0];
      expect(m).toBeGreaterThanOrEqual(28);
      expect(m).toBeLessThanOrEqual(55);
      const c = chordAt(t, prog, n.chord);
      const tones = chordTones(c).map(pcSemitone);
      const r = pcSemitone(c.root);
      switch (n.role) {
        case 'root': case 'octave': case 'anticipation': expect(pc(m)).toBe(r); break;
        case 'third': expect(pc(m)).toBe(tones[1]); break;
        case 'fifth': expect(tones).toContain(pc(m)); expect(pc(m - r)).toBe(c.kind === 'm7b5' || c.kind === 'dim' || c.kind === 'dim7' ? 6 : c.kind === 'aug' ? 8 : 7); break;
        case 'seventh': expect(pc(m - r)).toBe(c.kind === 'maj7' ? 11 : 10); break;
        case 'sixth': expect(pc(m - r)).toBe(9); break;
        case 'approach': {
          const next = parseChord(prog.chords[(n.chord + 1) % prog.chords.length].symbol)!;
          const d = Math.abs(pc(m - pcSemitone(next.root)));
          expect(d === 1 || d === 11).toBe(true);
          break;
        }
        default: throw new Error(`bass note without a role at ${n.tick}`);
      }
    }
  });
  it('comping plays the chord: its 3rd (when it has one) and only chord tones or 6/9/13 colours', () => {
    for (const n of t.notes.filter((x) => x.part === 'comp')) {
      const c = chordAt(t, prog, n.chord);
      const r = pcSemitone(c.root);
      const tones = chordTones(c).map(pcSemitone);
      const allowed = new Set([...tones, pc(r + 2), pc(r + 9)]);
      for (const m of n.midis!) expect(allowed.has(pc(m)), `${prog.chords[n.chord].symbol} at ${n.tick}: ${m}`).toBe(true);
      const hasThird = c.kind !== '5' && tones.length > 2 && !c.kind.startsWith('sus');
      const isPartial = n.midis!.length <= 2; // boogie dyads and montuno fragments
      if (hasThird && !isPartial) expect(n.midis!.map(pc)).toContain(tones[1]);
    }
  });
});

describe('style-specific rhythm', () => {
  it('shuffle and swing put off-beats on the last triplet (2:1)', () => {
    for (const id of ['blues-shuffle', 'jazz-swing'] as StyleId[]) {
      const t = renderBacking(id, defaultProgression(id));
      const offs = t.notes.filter((n) => n.part === 'drums' && n.tick % Q !== 0).map((n) => n.tick % Q);
      expect(offs.length).toBeGreaterThan(0);
      expect(new Set(offs)).toEqual(new Set([(2 * Q) / 3]));
    }
  });
  it('straight styles keep off-beats on the eighth', () => {
    for (const id of ['bossa', 'grunge'] as StyleId[]) {
      const t = renderBacking(id, defaultProgression(id));
      for (const n of t.notes) expect(n.tick % (Q / 4)).toBe(0);
    }
  });
  it('son clave is 3–2: 1, &2, 4 | 2, 3', () => {
    const t = renderBacking('son', defaultProgression('son'));
    const clave = t.notes.filter((n) => n.drum === 'clave' && n.tick < 2 * BAR).map((n) => n.tick / E);
    expect(clave).toEqual([0, 3, 6, 10, 12]);
  });
  it('son tumbao never plays on beat 1, and beat 4 anticipates the next chord', () => {
    const p = defaultProgression('son');
    const t = renderBacking('son', p);
    const bass = t.notes.filter((n) => n.part === 'bass');
    expect(bass.some((n) => n.tick % BAR === 0)).toBe(false);
    for (const n of bass.filter((x) => x.tick % BAR === 3 * Q)) {
      const nextBar = (n.tick + Q) % t.totalTicks;
      const idx = t.chordStarts.filter((s) => s <= nextBar).length - 1;
      expect(pc(n.midis![0])).toBe(pcSemitone(parseChord(p.chords[idx].symbol)!.root));
    }
  });
  it('bossa clave is 1, &2, 4 | 2, &3 on the cross-stick', () => {
    const t = renderBacking('bossa', defaultProgression('bossa'));
    expect(t.notes.filter((n) => n.drum === 'rim' && n.tick < 2 * BAR).map((n) => n.tick / E)).toEqual([0, 3, 6, 10, 13]);
  });
  it('jazz bass walks in quarters, one note per beat, root on each chord change', () => {
    const p = defaultProgression('jazz-swing');
    const t = renderBacking('jazz-swing', p);
    const bass = t.notes.filter((n) => n.part === 'bass');
    expect(bass).toHaveLength(t.totalTicks / Q);
    for (const s of t.chordStarts) expect(bass.find((n) => n.tick === s)!.role).toBe('root');
  });
  it('jazz piano voicings are rootless and contain 3rd and 7th', () => {
    for (const s of ['Dm7', 'G7', 'Cmaj7', 'A7', 'Bm7b5']) {
      const c = parseChord(s)!;
      const v = voicing(c, null, { lo: 53, hi: 72, rootless: true });
      const tones = chordTones(c).map(pcSemitone);
      expect(v.map(pc)).toContain(tones[1]);
      expect(v.map(pc)).toContain(tones[3]);
      if (s !== 'Bm7b5') expect(v.map(pc)).not.toContain(pcSemitone(c.root));
      for (const m of v) expect(m >= 53 && m <= 72).toBe(true);
    }
  });
});

import { EXERCISES } from '../src/improv/exercises';
describe('context exercises', () => {
  it('every exercise names real notes from its own progression', () => {
    for (const ex of EXERCISES) {
      const p = ex.progression();
      const steps = ex.task(p);
      expect(steps.length).toBeGreaterThanOrEqual(3);
      for (const s of steps) expect(s).not.toMatch(/undefined|NaN|\[object/);
      expect(renderBacking(ex.style, p).notes.length).toBeGreaterThan(0);
    }
  });
  it('tasks follow the key: blues in A names C♯ as the 3rd of A7; in B♭ it names D', () => {
    const ex = EXERCISES.find((e) => e.id === 'blues-pentatonic')!;
    expect(ex.task(ex.progression()).join(' ')).toContain('A7: Do♯');
    const bb = ex.progression({ tonic: { step: 'B', alter: -1 }, mode: 'major' });
    expect(ex.task(bb).join(' ')).toContain('B♭7: Re');
    expect(ex.task(bb).join(' ')).toContain('Si♭ Re♭ Mi♭ Fa La♭');
  });
  it('bossa exercise finds the secondary dominant and its non-diatonic 3rd', () => {
    const ex = EXERCISES.find((e) => e.id === 'bossa-colour')!;
    expect(ex.task(ex.progression()).join(' ')).toContain('E7 es el V del V: su 3ª (Sol♯) no está en Re mayor');
  });
  it('cumbia exercise raises the right 7th', () => {
    const ex = EXERCISES.find((e) => e.id === 'cumbia-harmonic-minor')!;
    expect(ex.task(ex.progression()).join(' ')).toContain('Sol♯ en vez de Sol');
  });
});
