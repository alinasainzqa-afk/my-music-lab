import { Duration, TimeSignature, dur, measureTicks, restDurations, ticks } from './duration';
import type { ChordSymbol } from './chords';
import { Pitch } from './pitch';

export type Articulation = 'staccato' | 'accent' | 'tenuto';
export type Dynamic = 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff';
export const DYNAMICS: Dynamic[] = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];

/** Explicit tablature position (MusicXML numbering: string 1 = highest string). */
export interface FretPosition {
  string: number;
  fret: number;
}

export interface NoteEvent {
  kind: 'note';
  id: string;
  /** One pitch = single note, several = chord (stored low → high). */
  pitches: Pitch[];
  duration: Duration;
  tieToNext?: boolean;
  articulations?: Articulation[];
  /** Dynamic marking that starts at this note */
  dynamic?: Dynamic;
  /** Optional explicit frets, one per pitch (low → high). Otherwise TAB is computed. */
  frets?: FretPosition[];
  /** A slur starts at this note (one slur at a time per part; no nesting) */
  slurStart?: boolean;
  /** A slur ends at this note */
  slurStop?: boolean;
}

export interface RestEvent {
  kind: 'rest';
  id: string;
  duration: Duration;
  /** A whole-measure rest (centred, lasts the full measure in any meter). */
  measureRest?: boolean;
}

export type MusicEvent = NoteEvent | RestEvent;

export interface Measure {
  id: string;
  events: MusicEvent[];
}

export interface Part {
  id: string;
  instrumentId: string;
  name: string;
  measures: Measure[];
  /** Mixer state; 0..1 */
  volume: number;
  /** -1..1 */
  pan: number;
  muted: boolean;
  solo: boolean;
  /** Show a tablature staff under the notation (fretted instruments only) */
  tab?: boolean;
}

export type Mode = 'major' | 'minor';

export interface Score {
  id: string;
  title: string;
  composer: string;
  tempoBpm: number;
  keyFifths: number;
  mode: Mode;
  timeSig: TimeSignature;
  parts: Part[];
  /** Chord symbols, shared by all parts (printed above the top staff) */
  chords?: ChordSymbol[];
  /** Measure indexes with a start-repeat barline (left side) */
  repeatStarts?: number[];
  /** Measure indexes with an end-repeat barline (right side); played twice */
  repeatEnds?: number[];
  /** 1st/2nd ending brackets over measure ranges (inclusive) */
  voltas?: Volta[];
  /** Song form: each section runs from its start measure to the next section's start (engraved as rehearsal marks) */
  sections?: Section[];
}

export interface Section {
  id: string;
  /** "Intro", "A", "Verse", "Chorus"… */
  name: string;
  start: number;
  /** Composer's annotation for this section */
  note?: string;
}

export interface Volta {
  start: number;
  end: number;
  /** 1 = first time through, 2 = second time */
  number: number;
}

let counter = 0;
export function newId(prefix = 'e'): string {
  counter = (counter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

export function eventTicks(e: MusicEvent, ts: TimeSignature): number {
  if (e.kind === 'rest' && e.measureRest) return measureTicks(ts);
  return ticks(e.duration);
}

export function measureRest(): RestEvent {
  return { kind: 'rest', id: newId('r'), duration: dur('whole'), measureRest: true };
}

export function emptyMeasure(): Measure {
  return { id: newId('m'), events: [measureRest()] };
}

/** Rests that fill `length` ticks starting at `start` inside a measure. */
export function fillRests(start: number, length: number, ts: TimeSignature): RestEvent[] {
  if (length <= 0) return [];
  if (start === 0 && length === measureTicks(ts)) return [measureRest()];
  return restDurations(start, length, ts).map((d) => ({ kind: 'rest', id: newId('r'), duration: d }));
}

export function createPart(instrumentId: string, name: string, measureCount: number): Part {
  return {
    id: newId('p'),
    instrumentId,
    name,
    measures: Array.from({ length: measureCount }, emptyMeasure),
    volume: 0.8,
    pan: 0,
    muted: false,
    solo: false,
  };
}

export interface NewScoreOptions {
  title: string;
  composer?: string;
  tempoBpm?: number;
  keyFifths?: number;
  mode?: Mode;
  timeSig?: TimeSignature;
  measures?: number;
  instruments?: { id: string; name: string }[];
}

export function createScore(o: NewScoreOptions): Score {
  const measures = o.measures ?? 8;
  return {
    id: newId('s'),
    title: o.title,
    composer: o.composer ?? '',
    tempoBpm: o.tempoBpm ?? 96,
    keyFifths: o.keyFifths ?? 0,
    mode: o.mode ?? 'major',
    timeSig: o.timeSig ?? { beats: 4, beatType: 4 },
    parts: (o.instruments ?? []).map((i) => createPart(i.id, i.name, measures)),
  };
}

export function measureCount(s: Score): number {
  return s.parts[0]?.measures.length ?? 0;
}

/** Onset (ticks from measure start) of each event in a measure. */
export function onsets(m: Measure, ts: TimeSignature): number[] {
  let t = 0;
  return m.events.map((e) => {
    const start = t;
    t += eventTicks(e, ts);
    return start;
  });
}

export const KEY_NAMES_MAJOR: Record<number, string> = {
  [-7]: 'C♭', [-6]: 'G♭', [-5]: 'D♭', [-4]: 'A♭', [-3]: 'E♭', [-2]: 'B♭', [-1]: 'F',
  0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F♯', 7: 'C♯',
};
export const KEY_NAMES_MINOR: Record<number, string> = {
  [-7]: 'A♭', [-6]: 'E♭', [-5]: 'B♭', [-4]: 'F', [-3]: 'C', [-2]: 'G', [-1]: 'D',
  0: 'A', 1: 'E', 2: 'B', 3: 'F♯', 4: 'C♯', 5: 'G♯', 6: 'D♯', 7: 'A♯',
};
export function keyName(fifths: number, mode: Mode): string {
  // Letter names → solfège for display ("Si♭ mayor")
  const letter = (mode === 'major' ? KEY_NAMES_MAJOR : KEY_NAMES_MINOR)[fifths];
  const solfeo: Record<string, string> = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };
  return `${solfeo[letter[0]]}${letter.slice(1)} ${mode === 'major' ? 'mayor' : 'menor'}`;
}
