import { describe, expect, it } from 'vitest';
import { chordName, chordTones, parseChord, pcName, pcSemitone } from '../src/domain/chords';
import {
  Key, SCALES, ScaleId, analyzeChord, diatonicTriad, isDiatonic, numeralToChord, resolveChordInput, samePc, scaleNotes, scalesForChord, suggestNext, transposeProgression,
} from '../src/domain/harmony';

const k = (t: string, mode: 'major' | 'minor' = 'major'): Key => ({ tonic: parseChord(t)!.root, mode });
const names = (pcs: { step: string; alter: number }[]) => pcs.map((p) => pcName(p as never)).join(' ');
const sym = (key: Key, n: string) => chordName(numeralToChord(key, n)!);
const chord = (t: string) => parseChord(t)!;

describe('scales are spelled, not just semitones', () => {
  it('modes of C major and their characteristic notes', () => {
    expect(names(scaleNotes(chord('C').root, 'ionian'))).toBe('C D E F G A B');
    expect(names(scaleNotes(chord('D').root, 'dorian'))).toBe('D E F G A B C');
    expect(names(scaleNotes(chord('F').root, 'lydian'))).toBe('F G A B C D E');
    expect(names(scaleNotes(chord('G').root, 'mixolydian'))).toBe('G A B C D E F');
    expect(names(scaleNotes(chord('Bb').root, 'mixolydian'))).toBe('B♭ C D E♭ F G A♭');
    expect(names(scaleNotes(chord('F#').root, 'ionian'))).toBe('F♯ G♯ A♯ B C♯ D♯ E♯');
    expect(names(scaleNotes(chord('E').root, 'phrygian-dominant'))).toBe('E F G♯ A B C D');
    expect(names(scaleNotes(chord('A').root, 'blues'))).toBe('A C D E♭ E G');
  });
  it('every scale has one letter per degree (7-note scales) and ascending semitones', () => {
    for (const id of Object.keys(SCALES) as ScaleId[]) {
      const n = scaleNotes(chord('Eb').root, id);
      const semis = SCALES[id].intervals.map((i) => i.semitones);
      expect(semis).toEqual([...semis].sort((a, b) => a - b));
      expect(n).toHaveLength(SCALES[id].degrees.length);
      // The altered scale is spelled as chord tensions (♭9 and ♯9 share a letter), as jazz players read it
      if (n.length === 7 && id !== 'altered') expect(new Set(n.map((p) => p.step)).size).toBe(7);
    }
  });
});

describe('Roman numerals', () => {
  it('major key: diatonic triads and sevenths', () => {
    const C = k('C');
    expect(['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'].map((n) => sym(C, n))).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'B°'.replace('°', 'dim')]);
    expect(['Imaj7', 'ii7', 'V7', 'viiø7'].map((n) => sym(C, n))).toEqual(['Cmaj7', 'Dm7', 'G7', 'Bm7♭5']);
  });
  it('minor key: natural-minor chords, harmonic-minor V and vii°', () => {
    const Am = k('A', 'minor');
    expect(['i', 'iiø7', 'III', 'iv', 'v', 'V7', 'VI', 'VII', 'vii°7'].map((n) => sym(Am, n))).toEqual(['Am', 'Bm7♭5', 'C', 'Dm', 'Em', 'E7', 'F', 'G', 'G♯dim7']);
  });
  it('borrowed and secondary chords are spelled from the key', () => {
    expect(sym(k('C'), '♭VII')).toBe('B♭');
    expect(sym(k('C'), 'bVI')).toBe('A♭');
    expect(sym(k('C'), 'iv')).toBe('Fm');
    expect(sym(k('C'), 'V7/V')).toBe('D7');
    expect(sym(k('C'), 'V7/ii')).toBe('A7');
    expect(sym(k('Eb'), 'V7/vi')).toBe('G7');
    expect(sym(k('F#'), 'IV')).toBe('B');
    expect(sym(k('Db'), 'V7/V')).toBe('E♭7');
  });
  it('analysis is the inverse of numeralToChord, and names secondary dominants and borrowings', () => {
    const C = k('C');
    for (const n of ['I', 'ii7', 'iii', 'IV', 'V7', 'vi7', 'viiø7', 'Imaj7']) expect(analyzeChord(C, numeralToChord(C, n)!).numeral).toBe(n);
    expect(analyzeChord(C, chord('D7'))).toMatchObject({ numeral: 'V7/V', diatonic: false });
    expect(analyzeChord(C, chord('E7')).numeral).toBe('V7/vi');
    expect(analyzeChord(C, chord('Bb'))).toMatchObject({ numeral: '♭VII', diatonic: false });
    expect(analyzeChord(C, chord('C7'))).toMatchObject({ numeral: 'I7' });
    expect(analyzeChord(C, chord('C7')).note).toMatch(/el I7 del blues/);
    expect(analyzeChord(C, chord('Fm')).note).toMatch(/prestado de Do menor/);
    const Am = k('A', 'minor');
    expect(analyzeChord(Am, chord('E7'))).toMatchObject({ numeral: 'V7', diatonic: true });
    expect(analyzeChord(Am, chord('G#dim')).numeral).toBe('vii°');
    expect(analyzeChord(Am, chord('C')).numeral).toBe('III');
  });
  it('diatonic triads match chord quality in every major and minor key', () => {
    for (const t of ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'F', 'Bb', 'Eb', 'Ab', 'Db']) {
      expect([0, 1, 2, 3, 4, 5, 6].map((d) => diatonicTriad(k(t), d).kind)).toEqual(['', 'm', 'm', '', '', 'm', 'dim']);
      expect([0, 1, 2, 3, 4, 5, 6].map((d) => diatonicTriad(k(t, 'minor'), d).kind)).toEqual(['m', 'dim', '', 'm', '', '', 'dim']);
      for (let d = 0; d < 7; d++) expect(isDiatonic(k(t), diatonicTriad(k(t), d))).toBe(true);
    }
  });
  it('chord input accepts numerals or symbols', () => {
    expect(resolveChordInput(k('G'), 'ii7')).toBe('Am7');
    expect(resolveChordInput(k('G'), 'Bbmaj7')).toBe('Bbmaj7'.replace('Bb', 'B♭'));
    expect(resolveChordInput(k('G'), 'bVII')).toBe('F');
    expect(resolveChordInput(k('G'), 'nonsense')).toBeNull();
  });
  it('transposing a progression keeps the numerals', () => {
    const p = { key: k('C'), chords: ['Dm7', 'G7', 'Cmaj7', 'A7'].map((s, i) => ({ id: String(i), symbol: s, beats: 4 })) };
    const t = transposeProgression(p, k('Eb'));
    expect(t.chords.map((c) => c.symbol)).toEqual(['Fm7', 'B♭7', 'E♭maj7', 'C7']);
    expect(t.chords.map((c) => analyzeChord(t.key, parseChord(c.symbol)!).numeral)).toEqual(['ii7', 'V7', 'Imaj7', 'V7/ii']);
  });
});

describe('chord–scale choices', () => {
  const first = (key: Key, c: string, style?: string) => scalesForChord(key, chord(c), style)[0];
  it('every suggested scale contains all chord tones', () => {
    for (const key of [k('C'), k('A', 'minor'), k('Bb'), k('E', 'minor')]) {
      for (const c of ['C', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7b5', 'D7', 'E7', 'Bb', 'Fm', 'Bdim7', 'Ab', 'Gm7', 'E', 'F#m7b5']) {
        for (const ch of scalesForChord(key, chord(c))) {
          if (ch.scale === 'blues' || ch.scale === 'major-pentatonic' || ch.scale === 'minor-pentatonic') continue; // subsets by design
          for (const t of ch.chordTones) expect(ch.notes.some((n) => samePc(n, t)), `${c} in ${pcName(key.tonic)} ${key.mode}: ${ch.scale} lacks ${pcName(t)}`).toBe(true);
        }
      }
    }
  });
  it('diatonic chords get the mode of the key, with the reason', () => {
    const C = k('C');
    expect(first(C, 'Dm7').scale).toBe('dorian');
    expect(first(C, 'G7').scale).toBe('mixolydian');
    expect(first(C, 'G7').reason).toMatch(/♭7 de Sol mixolidio \(Fa\) es la 7ª del V7/);
    expect(first(C, 'Fmaj7').scale).toBe('lydian');
    expect(first(C, 'Bm7b5').scale).toBe('locrian');
    // same notes as the key: inside playing
    expect(names(first(C, 'Em7').notes)).toBe('E F G A B C D');
  });
  it('a dominant resolving to minor gets phrygian dominant', () => {
    expect(first(k('A', 'minor'), 'E7').scale).toBe('phrygian-dominant');
    expect(first(k('A', 'minor'), 'E').scale).toBe('phrygian-dominant');
    expect(first(k('C'), 'E7').scale).toBe('phrygian-dominant'); // V7/vi → Am
    expect(first(k('C'), 'D7').scale).toBe('mixolydian'); // V7/V → G major
  });
  it('blues style puts the blues scale of the key first over every chord', () => {
    for (const c of ['A7', 'D7', 'E7']) {
      const b = first(k('A'), c, 'blues');
      expect(b.scale).toBe('blues');
      expect(names(b.notes)).toBe('A C D E♭ E G');
      if (c === 'A7') expect(b.tensions.map((t) => `${pcName(t.pc)}=${t.label}`)).toEqual(['C=♯9', 'D=11', 'E♭=♯11']);
    }
  });
  it('avoid notes are the half step above a chord tone', () => {
    const cmaj = first(k('C'), 'Cmaj7');
    expect(cmaj.avoid.map((a) => pcName(a.pc))).toEqual(['F']);
    expect(first(k('C'), 'Dm7').avoid).toEqual([]);
    expect(first(k('C'), 'Fmaj7').avoid).toEqual([]);
    expect(first(k('C'), 'Am7').avoid.map((a) => pcName(a.pc))).toEqual(['F']);
  });
  it('tensions are labelled as 9 / 11 / 13', () => {
    expect(first(k('C'), 'Dm7').tensions.map((t) => `${pcName(t.pc)}=${t.label}`)).toEqual(['E=9', 'G=11', 'B=13']);
    expect(first(k('C'), 'Fmaj7').tensions.map((t) => t.label)).toEqual(['9', '♯11', '13']);
  });
});

describe('next-chord suggestions', () => {
  it('follow function and explain themselves', () => {
    const C = k('C');
    const afterII = suggestNext(C, chord('Dm7'));
    expect(afterII[0]).toMatchObject({ symbol: 'G7' });
    expect(afterII[0].reason).toMatch(/la 7ª del ii baja un semitono a la 3ª del V/);
    const afterV = suggestNext(C, chord('G7')).map((s) => s.symbol);
    expect(afterV).toEqual(expect.arrayContaining(['C', 'Am']));
    expect(suggestNext(C, chord('D7'))[0].symbol).toBe('G7');
    expect(suggestNext(C, chord('Bb')).map((s) => s.symbol)).toContain('C');
    for (const s of suggestNext(C, chord('C'))) expect(s.reason.length).toBeGreaterThan(20);
  });
  it('every suggestion is a real chord whose tones are consistent', () => {
    for (const key of [k('C'), k('E', 'minor'), k('Ab')]) {
      for (const c of [null, chord('C'), chord('G7'), chord('Am'), chord('F')]) {
        for (const s of suggestNext(key, c)) {
          const p = parseChord(s.symbol.replace('♭5', 'b5'));
          expect(p, s.symbol).not.toBeNull();
          expect(chordTones(p!).every((t) => pcSemitone(t) >= 0)).toBe(true);
        }
      }
    }
  });
});

describe('transposition keeps spelling sane', () => {
  it('down a half step and across letters', () => {
    const p = { key: k('E', 'minor'), chords: ['E5', 'G5', 'A5', 'C5', 'B7'].map((s, i) => ({ id: String(i), symbol: s, beats: 4 })) };
    expect(transposeProgression(p, k('Eb', 'minor')).chords.map((c) => c.symbol)).toEqual(['E♭5', 'G♭5', 'A♭5', 'C♭5', 'B♭7']);
    expect(transposeProgression(p, k('F#', 'minor')).chords.map((c) => c.symbol)).toEqual(['F♯5', 'A5', 'B5', 'D5', 'C♯7']);
    expect(transposeProgression(p, k('D', 'minor')).chords.map((c) => c.symbol)).toEqual(['D5', 'F5', 'G5', 'B♭5', 'A7']);
  });
});
