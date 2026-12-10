/**
 * Bridges between improvisation and composition: a progression becomes a score (chord symbols, an empty
 * melody staff and, if asked, an arranged bass line), and a stretch of a score becomes a progression again.
 */
import { BassStyle, arrangeBass } from '../domain/arrange';
import { ChordSymbol, chordName, parseChord } from '../domain/chords';
import { PPQ, measureTicks } from '../domain/duration';
import { Key, Progression } from '../domain/harmony';
import { Score, createScore, newId } from '../domain/score';
import { getInstrument } from '../domain/instruments';
import { fifthsOf } from '../domain/transpose';

/** Key signature of a key, from the tonic's spelling on the line of fifths (G♭ major = 6♭, F♯ major = 6♯). */
export function keyFifthsOf(k: Key): number {
  const f = fifthsOf({ ...k.tonic, octave: 4 }) - (k.mode === 'minor' ? 3 : 0);
  if (f < -7 || f > 7) throw new Error(`${chordName({ root: k.tonic, kind: '' })} ${k.mode} needs more than seven sharps or flats; use its enharmonic key`);
  return f;
}

export interface DevelopOptions {
  title: string;
  bpm: number;
  /** Instrument for the (empty) melody staff */
  melody?: string;
  bass?: BassStyle | null;
  /** Repeat the progression this many times */
  times?: number;
}

/** A new score from a progression: chord symbols over 4/4 measures, a melody staff, optionally a bass line. */
export function progressionToScore(p: Progression, o: DevelopOptions): { score: Score; explanation: string[] } {
  const times = Math.max(1, o.times ?? 1);
  const beats = p.chords.reduce((a, c) => a + c.beats, 0);
  const measures = Math.max(1, Math.ceil((beats * times) / 4));
  const melody = o.melody ?? 'violin';
  let score = createScore({ title: o.title, tempoBpm: o.bpm, keyFifths: keyFifthsOf(p.key), mode: p.key.mode, measures, instruments: [{ id: melody, name: getInstrument(melody).name }] });
  const chords: ChordSymbol[] = [];
  let beat = 0;
  for (let t = 0; t < times; t++)
    for (const c of p.chords) {
      const parsed = parseChord(c.symbol);
      if (!parsed) throw new Error(`Not a chord: ${c.symbol}`);
      chords.push({ ...parsed, id: newId('h'), measureIndex: Math.floor(beat / 4), offset: (beat % 4) * PPQ });
      beat += c.beats;
    }
  score = { ...score, chords };
  const explanation = [`${p.chords.length} chord${p.chords.length === 1 ? '' : 's'}${times > 1 ? ` × ${times}` : ''} written as chord symbols over ${measures} measures of 4/4, in ${keyLabelOf(p.key)}.`, `An empty ${getInstrument(melody).name.toLowerCase()} staff is ready for the melody.`];
  if (o.bass) {
    const r = arrangeBass(score, o.bass);
    score = r.score;
    explanation.push(...r.explanation);
  }
  return { score, explanation };
}

const keyLabelOf = (k: Key) => `${chordName({ root: k.tonic, kind: '' })} ${k.mode}`;

/** The chords of measures [from, to) as a progression (beats between consecutive symbols). */
export function scoreProgression(s: Score, from: number, to: number, key: Key): Progression {
  const mt = measureTicks(s.timeSig);
  const beatTicks = PPQ * (4 / s.timeSig.beatType);
  const end = to * mt;
  const cs = [...(s.chords ?? [])]
    .filter((c) => c.measureIndex >= from && c.measureIndex < to)
    .sort((a, b) => a.measureIndex - b.measureIndex || a.offset - b.offset);
  return {
    key,
    chords: cs.map((c, i) => {
      const at = c.measureIndex * mt + c.offset;
      const next = cs[i + 1] ? cs[i + 1].measureIndex * mt + cs[i + 1].offset : end;
      return { id: newId('pc'), symbol: chordName(c), beats: Math.max(1, Math.round((next - at) / beatTicks)) };
    }),
  };
}

/** Key of a score as a harmony Key (tonic from the key signature). */
export function scoreKey(s: Score): Key {
  const MAJ = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
  const MIN = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
  const name = (s.mode === 'minor' ? MIN : MAJ)[s.keyFifths + 7];
  return { tonic: parseChord(name)!.root, mode: s.mode };
}
