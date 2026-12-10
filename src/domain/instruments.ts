import { Pitch, parsePitch, toMidi } from './pitch';

export type ClefSign = 'G' | 'F' | 'C';

export interface Clef {
  sign: ClefSign;
  line: number;
  /** -1 = 8vb (guitar, bass), +1 = 8va */
  octaveChange: number;
}

/** 'keys' is a neutral piano-like timbre used by the ear-training drills (no instrument uses it). */
export type PlaybackPatch = 'bowed' | 'plucked' | 'bass' | 'reed' | 'keys' | 'drive';

export interface Instrument {
  id: string;
  name: string;
  shortName: string;
  clef: Clef;
  /** Practical sounding range */
  range: { low: Pitch; high: Pitch };
  /** Written = sounding + this (semitones). 0 for all launch instruments: octave clefs handle guitar/bass. */
  writtenTranspositionSemitones: number;
  /** General MIDI program (0-based) for MIDI export */
  midiProgram: number;
  patch: PlaybackPatch;
  /** Conventions shown in the inspector. */
  notes: string[];
  /** Fretted instruments: open strings low → high (sounding pitch) and the highest usable fret. */
  tuning?: Pitch[];
  maxFret?: number;
}

export const INSTRUMENTS: Record<string, Instrument> = {
  violin: {
    id: 'violin',
    name: 'Violin',
    shortName: 'Vln.',
    clef: { sign: 'G', line: 2, octaveChange: 0 },
    range: { low: parsePitch('G3'), high: parsePitch('E7') },
    writtenTranspositionSemitones: 0,
    midiProgram: 40,
    patch: 'bowed',
    notes: ['Open strings G3 D4 A4 E5', 'Above E7 is possible but impractical', 'Bowing and fingering marks planned'],
  },
  guitar: {
    id: 'guitar',
    name: 'Guitar',
    shortName: 'Gtr.',
    clef: { sign: 'G', line: 2, octaveChange: -1 },
    range: { low: parsePitch('E2'), high: parsePitch('B5') },
    writtenTranspositionSemitones: 0,
    midiProgram: 25,
    patch: 'plucked',
    notes: ['Standard tuning E2 A2 D3 G3 B3 E4', 'Treble 8vb clef (sounds an octave lower than plain treble)', 'TAB available (toggle in the part strip)'],
    tuning: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'].map(parsePitch),
    maxFret: 19,
  },
  bass: {
    id: 'bass',
    name: 'Electric Bass',
    shortName: 'Bass',
    clef: { sign: 'F', line: 4, octaveChange: -1 },
    range: { low: parsePitch('E1'), high: parsePitch('G4') },
    writtenTranspositionSemitones: 0,
    midiProgram: 33,
    patch: 'bass',
    notes: ['4-string E1 A1 D2 G2', 'Bass 8vb clef', 'TAB available (toggle in the part strip)'],
    tuning: ['E1', 'A1', 'D2', 'G2'].map(parsePitch),
    maxFret: 20,
  },
  melodica: {
    id: 'melodica',
    name: 'Melodica',
    shortName: 'Mel.',
    clef: { sign: 'G', line: 2, octaveChange: 0 },
    range: { low: parsePitch('F3'), high: parsePitch('F6') },
    writtenTranspositionSemitones: 0,
    midiProgram: 22,
    patch: 'reed',
    notes: ['37-key alto range F3–F6 (32-key models: F3–C6)', 'Phrase with breath in mind: mark breaths at phrase ends'],
  },
};

export function getInstrument(id: string): Instrument {
  const i = INSTRUMENTS[id];
  if (!i) throw new Error(`Unknown instrument "${id}"`);
  return i;
}

export function inRange(instrumentId: string, p: Pitch): boolean {
  const i = getInstrument(instrumentId);
  const m = toMidi(p);
  return m >= toMidi(i.range.low) && m <= toMidi(i.range.high);
}

/** A sensible starting pitch for note entry on this instrument. */
export function defaultEntryPitch(instrumentId: string): Pitch {
  switch (instrumentId) {
    case 'guitar':
      return parsePitch('E3');
    case 'bass':
      return parsePitch('A2');
    default:
      return parsePitch('B4');
  }
}
