/**
 * Style pattern library: turns a progression into a looping backing track (drums, bass, comping).
 * Pure functions on ticks (PPQ 960, 4/4), so every style is checked by tests: bass notes are chord
 * tones or stated approach notes, comping voicings contain the chord's 3rd and 7th, everything fits the loop.
 */
import { ChordSymbol, PitchClass, chordTones, parseChord, pcSemitone } from '../domain/chords';
import { PPQ } from '../domain/duration';
import { Key, Progression, numeralToChord } from '../domain/harmony';
import { PlaybackPatch } from '../domain/instruments';
import { newId } from '../domain/score';
import { chordName } from '../domain/chords';

export type StyleId = 'blues-shuffle' | 'bossa' | 'grunge' | 'jazz-swing' | 'son' | 'cumbia';
export type Drum = 'kick' | 'snare' | 'rim' | 'hat' | 'hat-open' | 'hat-foot' | 'ride' | 'crash' | 'clave' | 'conga-hi' | 'conga-lo' | 'guiro' | 'cowbell' | 'click';
export type BackingPart = 'drums' | 'bass' | 'comp';

export interface BackingNote {
  part: BackingPart;
  tick: number;
  dur: number;
  midis?: number[];
  drum?: Drum;
  velocity: number;
  /** Index of the progression chord this note belongs to */
  chord: number;
  /** For tests and the explanation panel: why this bass note */
  role?: 'root' | 'third' | 'fifth' | 'sixth' | 'seventh' | 'octave' | 'approach' | 'anticipation';
}

export interface BackingTrack {
  style: StyleId;
  notes: BackingNote[];
  totalTicks: number;
  /** Start tick of each progression chord */
  chordStarts: number[];
  bars: number;
}

export interface StyleDef {
  id: StyleId;
  name: string;
  feel: 'straight' | 'swing' | 'shuffle';
  tempo: { default: number; min: number; max: number };
  compPatch: PlaybackPatch;
  compName: string;
  /** The default key and progression (numerals, beats) */
  key: Key;
  progression: [string, number][];
  /** What each part plays and why: shown in the UI */
  explanation: string[];
  /** Scale-choice hint passed to scalesForChord */
  scaleStyle?: string;
}

const pc = (t: string): PitchClass => parseChord(t)!.root;
const Q = PPQ, E = PPQ / 2, S = PPQ / 4, BAR = 4 * PPQ;
/** Swung offbeat: the second eighth of a beat lands on the last triplet (2:1) */
const SWING_OFF = (2 * PPQ) / 3;

export const STYLES: Record<StyleId, StyleDef> = {
  'blues-shuffle': {
    id: 'blues-shuffle', name: 'Blues shuffle', feel: 'shuffle', tempo: { default: 92, min: 60, max: 150 },
    compPatch: 'drive', compName: 'Guitarra (boogie)', key: { tonic: pc('A'), mode: 'major' }, scaleStyle: 'blues',
    progression: [['I7', 4], ['IV7', 4], ['I7', 8], ['IV7', 8], ['I7', 8], ['V7', 4], ['IV7', 4], ['I7', 4], ['V7', 4]],
    explanation: [
      'Blues de 12 compases con quick change (IV en el compás 2) y turnaround (V en el compás 12).',
      'Shuffle: cada tiempo se divide en tresillo sin la nota del medio, así que los contratiempos caen tarde (largo–corto).',
      'El bajo camina 1–3–5–6 subiendo por el acorde y después ♭7–6–5–3 bajando, cuando el acorde dura dos compases.',
      'La guitarra hace la figura de boogie: fundamental con 5ª y después fundamental con 6ª, en las corcheas del shuffle.',
      'Batería: bombo en 1 y 3, redoblante en 2 y 4, hi-hat en el shuffle.',
    ],
  },
  bossa: {
    id: 'bossa', name: 'Bossa nova', feel: 'straight', tempo: { default: 132, min: 100, max: 170 },
    compPatch: 'plucked', compName: 'Guitarra criolla', key: { tonic: pc('D'), mode: 'major' },
    progression: [['Imaj7', 8], ['V7/V', 8], ['ii7', 4], ['V7', 4], ['Imaj7', 8]],
    explanation: [
      'Corcheas parejas, sentidas en dos. Se toca liviano.',
      'Bajo: fundamental en el 1 (negra con puntillo) y después la 5ª en el "y" del 2, sostenida hasta el 3.',
      'Cross-stick en la clave de bossa a lo largo de dos compases (1, y2, 4 | 2, y3); hi-hat cerrado en corcheas; el bombo sigue al bajo.',
      'La guitarra acompaña con voicings de cuatro notas (siempre 3ª y 7ª, más la 9ª en los acordes de séptima) en contratiempos sincopados.',
    ],
  },
  grunge: {
    id: 'grunge', name: 'Grunge', feel: 'straight', tempo: { default: 118, min: 80, max: 160 },
    compPatch: 'drive', compName: 'Guitarra distorsionada', key: { tonic: pc('E'), mode: 'minor' }, scaleStyle: 'grunge',
    progression: [['i5', 4], ['III5', 4], ['iv5', 4], ['VI5', 4]],
    explanation: [
      'Corcheas parejas y pesadas. Los power chords (fundamental, 5ª, octava) no tienen 3ª, así que el color lo dan el riff y la melodía: sirven la pentatónica menor y el eólico.',
      'El bajo dobla las fundamentales de la guitarra en corcheas.',
      'Batería: bombo en el 1, en el "y" del 2 y en el 3; redoblante en 2 y 4; hi-hat abierto en corcheas; crash al empezar cada vuelta.',
    ],
  },
  'jazz-swing': {
    id: 'jazz-swing', name: 'Jazz swing', feel: 'swing', tempo: { default: 140, min: 80, max: 240 },
    compPatch: 'keys', compName: 'Piano (rootless)', key: { tonic: pc('F'), mode: 'major' }, scaleStyle: 'jazz',
    progression: [['ii7', 4], ['V7', 4], ['Imaj7', 8], ['ii7', 4], ['V7', 4], ['iii7', 4], ['V7/ii', 4]],
    explanation: [
      'Corcheas swing (2:1). ii–V–I en la tónica y después iii–VI7 que vuelve al ii.',
      'Walking bass en negras: fundamental en el 1, notas del acorde en el camino y una aproximación cromática (un semitono arriba o abajo) a la fundamental siguiente.',
      'Ride "ding, ding-a, ding, ding-a", hi-hat de pie en 2 y 4, bombo muy suave en cada tiempo (feathering).',
      'El piano toca voicings sin fundamental (3ª, 7ª, 9ª o 13ª) con el ritmo Charleston: en el 1 y en el "y" del 2.',
    ],
  },
  son: {
    id: 'son', name: 'Son cubano', feel: 'straight', tempo: { default: 100, min: 80, max: 130 },
    compPatch: 'keys', compName: 'Piano (montuno)', key: { tonic: pc('C'), mode: 'major' },
    progression: [['I', 4], ['IV', 4], ['V7', 4], ['IV', 4]],
    explanation: [
      'Clave de son 3–2 en dos compases: 1, y2, 4 | 2, 3. Todo lo demás se ordena con ella.',
      'Tumbao del bajo: nada en el 1. Toca la 5ª en el "y" del 2 y, en el 4, la fundamental del acorde siguiente (anticipación), ligada sobre la barra.',
      'Congas: tonos abiertos en el 4 y el "y" del 4 (el tumbao). Cencerro en cada tiempo.',
      'El piano toca un montuno simplificado: una figura de acorde quebrado en corcheas, sincopada, que se repite cada dos compases.',
    ],
  },
  cumbia: {
    id: 'cumbia', name: 'Cumbia', feel: 'straight', tempo: { default: 92, min: 75, max: 115 },
    compPatch: 'plucked', compName: 'Guitarra (contratiempos)', key: { tonic: pc('A'), mode: 'minor' },
    progression: [['i', 8], ['VII', 8], ['III', 8], ['V7', 8]],
    explanation: [
      'Escrita acá en 4/4 (dos compases del 2/4 habitual). Corcheas parejas, firmes.',
      'Bajo: fundamental en el 1, la 5ª en el "y" del 2 como anacrusa, y en el 3.',
      'Güiro "chk-chiki" en cada tiempo (una corchea y dos semicorcheas). El tambor grave y la guitarra marcan los contratiempos.',
      'Bombo en 1 y 3.',
    ],
  },
};

export const STYLE_IDS = Object.keys(STYLES) as StyleId[];

/** The style's default progression, spelled in its default key (or another key). */
export function defaultProgression(style: StyleId, key = STYLES[style].key): Progression {
  const s = STYLES[style];
  return {
    key,
    chords: s.progression.map(([n, beats]) => ({ id: newId('pc'), symbol: chordName(numeralToChord(key, n)!), beats })),
  };
}

// ---------------- Voicing helpers ----------------

/** MIDI number for a pitch class, closest to `target` (ties go down). */
export function nearest(p: PitchClass, target: number): number {
  const base = pcSemitone(p);
  let best = base;
  for (let m = base; m < 128; m += 12) if (Math.abs(m - target) < Math.abs(best - target) || (Math.abs(m - target) === Math.abs(best - target) && m < best)) best = m;
  return best;
}

/** MIDI for a pitch class inside [lo, hi] closest to `prev` (bass lines move as little as possible). */
function inRange(p: PitchClass, lo: number, hi: number, prev: number): number {
  let best = -1;
  for (let m = pcSemitone(p); m <= hi; m += 12) if (m >= lo && (best < 0 || Math.abs(m - prev) < Math.abs(best - prev))) best = m;
  return best < 0 ? nearest(p, (lo + hi) / 2) : best;
}

type Chord = Pick<ChordSymbol, 'root' | 'kind' | 'bass'>;
const tonesOf = (c: Chord) => chordTones(c);
const third = (c: Chord) => tonesOf(c).length > 2 && c.kind !== '5' ? tonesOf(c)[1] : null;
const fifth = (c: Chord) => tonesOf(c).find((_, i, a) => a.length >= 3 ? i === 2 : i === 1)!;
const seventh = (c: Chord) => (tonesOf(c).length >= 4 ? tonesOf(c)[3] : null);

/** Interval above the root, as a pitch class */
function above(c: Chord, semis: number): PitchClass {
  // Use the chord tone or the key-neutral spelling for 6 and ♭7 above the root
  const steps = { 9: 5, 10: 6, 2: 1, 14: 8 } as Record<number, number>;
  const r = { ...c.root, octave: 4 };
  const st = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const idx = (st.indexOf(r.step) + (steps[semis] ?? 0)) % 7;
  const step = st[idx] as PitchClass['step'];
  const want = (pcSemitone(c.root) + semis) % 12;
  const natural = pcSemitone({ step, alter: 0 });
  let alter = want - natural;
  if (alter > 6) alter -= 12;
  if (alter < -6) alter += 12;
  return { step, alter };
}

/**
 * Close voicing for comping in [lo, hi], led from the previous voicing.
 * `rootless`: 3rd, 7th and a colour tone (9th or 13th) without the root (jazz piano).
 */
export function voicing(c: Chord, prev: number[] | null, opts: { lo: number; hi: number; rootless?: boolean; ninth?: boolean }): number[] {
  const t = tonesOf(c);
  let pcs: PitchClass[];
  if (opts.rootless && seventh(c) && third(c)) {
    const colour = c.kind === '7' || c.kind === '9' ? above(c, 9) : above(c, 2); // 13 on dominants, 9 elsewhere
    pcs = [third(c)!, fifth(c), seventh(c)!, colour];
    if (c.kind === 'm7b5' || c.kind === 'dim7') pcs = [third(c)!, fifth(c), seventh(c)!];
  } else {
    pcs = [...t];
    if (opts.ninth && t.length >= 4 && !['m7b5', 'dim7', 'mMaj7'].includes(c.kind) && t.length < 5) pcs = [t[1], t[2] ?? t[0], t[3], above(c, 2)];
  }
  const center = prev?.length ? prev.reduce((a, b) => a + b, 0) / prev.length : (opts.lo + opts.hi) / 2;
  // Choose each note near the centre, then sort and keep inside the range
  const notes = pcs.map((p) => {
    let m = nearest(p, center);
    while (m < opts.lo) m += 12;
    while (m > opts.hi) m -= 12;
    return m;
  });
  return [...new Set(notes)].sort((a, b) => a - b);
}

// ---------------- Generators ----------------

interface Span {
  chord: Chord;
  index: number;
  start: number;
  end: number;
}

function spans(p: Progression): { spans: Span[]; total: number } {
  let t = 0;
  const out: Span[] = [];
  p.chords.forEach((c, index) => {
    const chord = parseChord(c.symbol);
    if (!chord) throw new Error(`No es un acorde: ${c.symbol}`);
    const len = Math.max(1, Math.round(c.beats)) * Q;
    out.push({ chord, index, start: t, end: t + len });
    t += len;
  });
  // Pad the last chord so the loop is whole bars
  const total = Math.ceil(t / BAR) * BAR;
  if (out.length) out[out.length - 1].end = total;
  return { spans: out, total };
}

const spanAt = (ss: Span[], tick: number) => ss.find((s) => tick >= s.start && tick < s.end) ?? ss[ss.length - 1];
const offbeat = (feel: StyleDef['feel']) => (feel === 'straight' ? E : SWING_OFF);

/** Every beat (and offbeat) position in the loop */
function grid(total: number, step: number): number[] {
  const out: number[] = [];
  for (let t = 0; t < total; t += step) out.push(t);
  return out;
}

export function renderBacking(styleId: StyleId, p: Progression): BackingTrack {
  const style = STYLES[styleId];
  const { spans: ss, total } = spans(p);
  if (!ss.length) return { style: styleId, notes: [], totalTicks: 0, chordStarts: [], bars: 0 };
  const notes: BackingNote[] = [];
  const off = offbeat(style.feel);
  const drum = (tick: number, d: Drum, velocity: number, dur = S) => notes.push({ part: 'drums', tick, dur, drum: d, velocity, chord: spanAt(ss, tick).index });
  const bassNote = (tick: number, dur: number, midi: number, role: BackingNote['role'], chord: number, velocity = 0.8) =>
    notes.push({ part: 'bass', tick, dur, midis: [midi], velocity, chord, role });
  const comp = (tick: number, dur: number, midis: number[], velocity: number) => notes.push({ part: 'comp', tick, dur, midis, velocity, chord: spanAt(ss, tick).index });
  const BASS_LO = 28, BASS_HI = 50; // E1–D3
  let prevBass = 36;
  const bass = (_c: Chord, which: PitchClass) => (prevBass = inRange(which, BASS_LO, BASS_HI, prevBass));
  let prevVoicing: number[] | null = null;

  switch (styleId) {
    case 'blues-shuffle': {
      for (const t of grid(total, Q)) {
        const beat = (t / Q) % 4;
        drum(t, 'hat', 0.55);
        drum(t + off, 'hat', 0.35);
        if (beat === 0 || beat === 2) drum(t, 'kick', 0.85);
        if (beat === 1 || beat === 3) drum(t, 'snare', 0.8);
      }
      for (const s of ss) {
        const up: [PitchClass, BackingNote['role']][] = [[s.chord.root, 'root'], [third(s.chord) ?? s.chord.root, 'third'], [fifth(s.chord), 'fifth'], [above(s.chord, 9), 'sixth']];
        const down: [PitchClass, BackingNote['role']][] = [[seventh(s.chord) ?? above(s.chord, 10), 'seventh'], [above(s.chord, 9), 'sixth'], [fifth(s.chord), 'fifth'], [third(s.chord) ?? s.chord.root, 'third']];
        let i = 0;
        const rootMidi = inRange(s.chord.root, 33, 45, prevBass); // A1–A2: room for the 6th and ♭7 above
        for (let t = s.start; t < s.end; t += Q, i++) {
          const [p, role] = (Math.floor(i / 4) % 2 === 0 ? up : down)[i % 4];
          const m = rootMidi + ((pcSemitone(p) - pcSemitone(s.chord.root) + 12) % 12);
          bassNote(t, Q * 0.9, m, role, s.index);
          prevBass = m;
        }
        // Boogie: root+5th on the beat, root+6th on the shuffled off-beat
        const r = inRange(s.chord.root, 40, 52, 45);
        for (let t = s.start; t < s.end; t += Q) {
          notes.push({ part: 'comp', tick: t, dur: off * 0.9, midis: [r, r + 7], velocity: 0.7, chord: s.index });
          notes.push({ part: 'comp', tick: t + off, dur: (Q - off) * 0.9, midis: [r, r + 9], velocity: 0.55, chord: s.index });
        }
      }
      break;
    }
    case 'bossa': {
      const CLAVE = [0, 3 * E, 6 * E, BAR + 2 * E, BAR + 5 * E];
      for (let bar = 0; bar < total; bar += BAR) {
        for (let t = bar; t < bar + BAR; t += E) drum(t, 'hat', t % Q === 0 ? 0.4 : 0.28);
        const two = Math.floor(bar / BAR) % 2;
        for (const c of CLAVE) if ((c >= BAR ? 1 : 0) === two) drum(bar + (c % BAR), 'rim', 0.6);
        for (const k of [0, 3 * E, 4 * E, 7 * E]) drum(bar + k, 'kick', 0.5);
      }
      for (let bar = 0; bar < total; bar += BAR) {
        for (const half of [0, 2 * Q]) {
          const t = bar + half;
          const s = spanAt(ss, t);
          bassNote(t, 1.5 * Q, bass(s.chord, s.chord.bass ?? s.chord.root), 'root', s.index);
          const s2 = spanAt(ss, t + 1.5 * Q);
          bassNote(t + 1.5 * Q, E * 0.95, bass(s2.chord, fifth(s2.chord)), 'fifth', s2.index);
        }
      }
      // Comping on syncopated off-beats, two-bar figure
      for (let bar = 0; bar < total; bar += BAR) {
        const figure = Math.floor(bar / BAR) % 2 === 0 ? [0, 3 * E, 6 * E] : [E, 4 * E, 6 * E];
        for (const h of figure) {
          const s = spanAt(ss, bar + h);
          prevVoicing = voicing(s.chord, prevVoicing, { lo: 52, hi: 69, ninth: true });
          comp(bar + h, 1.4 * E, prevVoicing, 0.55);
        }
      }
      break;
    }
    case 'grunge': {
      for (let bar = 0; bar < total; bar += BAR) {
        if (bar === 0) drum(0, 'crash', 0.8, Q * 2);
        for (let t = bar; t < bar + BAR; t += E) drum(t, 'hat-open', t % Q === 0 ? 0.55 : 0.4);
        for (const k of [0, 3 * E, 4 * E]) drum(bar + k, 'kick', 0.9);
        for (const sn of [Q, 3 * Q]) drum(bar + sn, 'snare', 0.95);
      }
      for (const s of ss) {
        const r = inRange(s.chord.root, 28, 40, prevBass);
        prevBass = r;
        const g = inRange(s.chord.root, 40, 52, 45);
        for (let t = s.start; t < s.end; t += E) {
          bassNote(t, E * 0.9, r, 'root', s.index, t % Q === 0 ? 0.9 : 0.75);
          notes.push({ part: 'comp', tick: t, dur: E * 0.85, midis: [g, g + 7, g + 12], velocity: t % Q === 0 ? 0.8 : 0.6, chord: s.index });
        }
      }
      break;
    }
    case 'jazz-swing': {
      for (let t = 0; t < total; t += Q) {
        const beat = (t / Q) % 4;
        drum(t, 'ride', beat % 2 === 0 ? 0.55 : 0.6);
        if (beat === 1 || beat === 3) {
          drum(t + off, 'ride', 0.4);
          drum(t, 'hat-foot', 0.5);
        }
        drum(t, 'kick', 0.18);
      }
      ss.forEach((s, i) => {
        const next = ss[(i + 1) % ss.length];
        const beats = (s.end - s.start) / Q;
        for (let b = 0; b < beats; b++) {
          const t = s.start + b * Q;
          const last = b === beats - 1;
          let midi: number;
          let role: BackingNote['role'];
          if (b === 0) {
            midi = bass(s.chord, s.chord.bass ?? s.chord.root);
            role = 'root';
          } else if (last) {
            // Chromatic approach into the next root: from below if we're above it, else from above
            const target = inRange(next.chord.root, BASS_LO + 1, BASS_HI - 1, prevBass);
            midi = prevBass > target ? target + 1 : target - 1;
            role = 'approach';
          } else {
            const options: [PitchClass, BackingNote['role']][] = [[third(s.chord) ?? fifth(s.chord), 'third'], [fifth(s.chord), 'fifth'], [seventh(s.chord) ?? s.chord.root, seventh(s.chord) ? 'seventh' : 'octave']];
            const [p, r] = options[(b - 1) % options.length];
            midi = inRange(p, BASS_LO, BASS_HI, prevBass);
            role = r;
          }
          prevBass = midi;
          bassNote(t, Q * 0.92, midi, role, s.index, b === 0 ? 0.85 : 0.72);
        }
        // Charleston comping per bar of this chord: beat 1 and swung "and" of 2
        for (let bar = s.start; bar < s.end; bar += BAR) {
          prevVoicing = voicing(s.chord, prevVoicing, { lo: 53, hi: 72, rootless: true });
          comp(bar, Q * 0.8, prevVoicing, 0.5);
          if (bar + Q + off < s.end) comp(bar + Q + off, Q * 0.5, prevVoicing, 0.45);
        }
      });
      break;
    }
    case 'son': {
      const CLAVE = [0, 3 * E, 6 * E, BAR + Q, BAR + 2 * Q];
      for (let bar = 0; bar < total; bar += BAR) {
        const two = Math.floor(bar / BAR) % 2;
        for (const c of CLAVE) if ((c >= BAR ? 1 : 0) === two) drum(bar + (c % BAR), 'clave', 0.75);
        for (let b = 0; b < 4; b++) drum(bar + b * Q, 'cowbell', b === 0 ? 0.5 : 0.35);
        drum(bar + Q, 'conga-hi', 0.4);
        drum(bar + 3 * Q, 'conga-lo', 0.65);
        drum(bar + 3 * Q + E, 'conga-lo', 0.6);
      }
      // Tumbao: "&2" = the 5th of the chord under beat 3, beat 4 = the root of the next downbeat's chord, held across the bar
      for (let bar = 0; bar < total; bar += BAR) {
        const s = spanAt(ss, bar + 2 * Q);
        bassNote(bar + 3 * E, Q + E, bass(s.chord, fifth(s.chord)), 'fifth', s.index);
        const nextTick = (bar + BAR) % total;
        const n = spanAt(ss, nextTick);
        bassNote(bar + 3 * Q, Q + 3 * E, bass(n.chord, n.chord.root), 'anticipation', n.index);
      }
      // Montuno: syncopated broken chord, two-bar figure on eighths
      const FIG = [[0, 'low'], [1, 'mid'], [3, 'high'], [4, 'mid'], [6, 'high'], [8, 'low'], [10, 'mid'], [11, 'high'], [13, 'mid'], [14, 'high']] as const;
      for (let bar = 0; bar < total; bar += 2 * BAR) {
        for (const [e, part] of FIG) {
          const t = bar + e * E;
          if (t >= total) continue;
          const s = spanAt(ss, t);
          const v = voicing(s.chord, prevVoicing, { lo: 60, hi: 79 });
          prevVoicing = v;
          const chosen = part === 'low' ? [v[0], v[0] + 12] : part === 'mid' ? v.slice(1, 3) : v.slice(-2);
          comp(t, E * 0.8, chosen, part === 'low' ? 0.6 : 0.48);
        }
      }
      break;
    }
    case 'cumbia': {
      for (let t = 0; t < total; t += Q) {
        const beat = (t / Q) % 4;
        drum(t, 'guiro', 0.55, E);
        drum(t + E, 'guiro', 0.35, S);
        drum(t + E + S, 'guiro', 0.35, S);
        drum(t + E, 'conga-lo', 0.55);
        if (beat === 0 || beat === 2) drum(t, 'kick', 0.75);
      }
      for (let bar = 0; bar < total; bar += BAR) {
        const s = spanAt(ss, bar);
        bassNote(bar, Q * 0.95, bass(s.chord, s.chord.bass ?? s.chord.root), 'root', s.index);
        const s2 = spanAt(ss, bar + 3 * E);
        bassNote(bar + 3 * E, E * 0.9, bass(s2.chord, fifth(s2.chord)), 'fifth', s2.index, 0.65);
        const s3 = spanAt(ss, bar + 2 * Q);
        bassNote(bar + 2 * Q, Q * 0.95, bass(s3.chord, fifth(s3.chord)), 'fifth', s3.index);
        for (let b = 0; b < 4; b++) {
          const t = bar + b * Q + E;
          const sc = spanAt(ss, t);
          prevVoicing = voicing(sc.chord, prevVoicing, { lo: 57, hi: 74 });
          comp(t, E * 0.6, prevVoicing, 0.5);
        }
      }
      break;
    }
  }
  notes.sort((a, b) => a.tick - b.tick);
  return { style: styleId, notes, totalTicks: total, chordStarts: ss.map((s) => s.start), bars: total / BAR };
}

export const TICKS_PER_BAR = BAR;
