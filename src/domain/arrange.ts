/**
 * Rule-based arranging helpers. Transparent on purpose: every result comes with an explanation
 * of what was done and why, and lands as a normal, editable part (undoable).
 */
import { TimedPitches, measuresFromTimed } from './build';
import { ChordSymbol, PitchClass, chordName, chordTones, pcName, pcSemitone } from './chords';
import { beatGroupTicks, isCompound, measureTicks } from './duration';
import { getInstrument, inRange } from './instruments';
import { Pitch, fromMidi, toMidi } from './pitch';
import { notaOct } from './chords';
import { EditError, addPart } from './operations';
import { FretPosition, NoteEvent, Score, newId } from './score';
import { MAX_SPAN } from './tab';

export interface ArrangeResult {
  score: Score;
  partId: string;
  explanation: string[];
}

interface Span {
  chord: ChordSymbol;
  start: number;
  end: number;
}

export function chordSpans(s: Score): Span[] {
  const mt = measureTicks(s.timeSig);
  const total = (s.parts[0]?.measures.length ?? 0) * mt;
  const cs = [...(s.chords ?? [])].sort((a, b) => a.measureIndex - b.measureIndex || a.offset - b.offset);
  if (!cs.length) throw new EditError('Primero agregá cifrado (Ctrl+K en el cursor): el arreglador trabaja a partir de la armonía.');
  return cs.map((c, i) => ({
    chord: c,
    start: c.measureIndex * mt + c.offset,
    end: i + 1 < cs.length ? cs[i + 1].measureIndex * mt + cs[i + 1].offset : total,
  }));
}

/** Pieces of [start, end) cut at barlines. */
function byMeasure(start: number, end: number, mt: number): [number, number][] {
  const out: [number, number][] = [];
  for (let t = start; t < end; ) {
    const e = Math.min(end, (Math.floor(t / mt) + 1) * mt);
    out.push([t, e]);
    t = e;
  }
  return out;
}

/** Pitch of a pitch class in the octave closest to `near` (MIDI), clamped into [lo, hi]. */
function placeNear(pc: PitchClass, near: number, lo: number, hi: number): Pitch {
  let best: Pitch | null = null;
  let bestD = Infinity;
  for (let oct = 0; oct <= 7; oct++) {
    const p: Pitch = { ...pc, octave: oct };
    const m = toMidi(p);
    if (m < lo || m > hi) continue;
    const d = Math.abs(m - near);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best) throw new Error(`No hay ${pcName(pc)} entre ${lo} y ${hi}`);
  return best;
}

function withPart(s: Score, instrumentId: string, name: string, notes: TimedPitches[], tab = false): { score: Score; partId: string } {
  let score = addPart(s, instrumentId);
  const part = score.parts.at(-1)!;
  const measures = measuresFromTimed(notes, part.measures.length, s.timeSig);
  score = { ...score, parts: score.parts.map((p) => (p.id === part.id ? { ...p, name, measures, ...(tab ? { tab: true } : {}) } : p)) };
  return { score, partId: part.id };
}

// ---------------------------------------------------------------- Bass lines

export type BassStyle = 'roots' | 'root-fifth' | 'eighths' | 'walking';
export const BASS_STYLES: Record<BassStyle, string> = {
  roots: 'Fundamentales, una por compás',
  'root-fifth': 'Fundamental – quinta',
  eighths: 'Fundamentales en corcheas, empujando',
  walking: 'Walking en negras',
};

const BASS_LO = 28; // E1
const BASS_HI = 50; // D3

export function arrangeBass(s: Score, style: BassStyle): ArrangeResult {
  const spans = chordSpans(s);
  const mt = measureTicks(s.timeSig);
  const group = beatGroupTicks(s.timeSig);
  const walkable = !isCompound(s.timeSig) && s.timeSig.beatType === 4;
  const notes: TimedPitches[] = [];
  let prev = 40; // E2: comfortable middle of the bass
  const explanation: string[] = [];

  const rootOf = (c: ChordSymbol) => c.bass ?? c.root;
  const fifthOf = (c: ChordSymbol): PitchClass => {
    const tones = chordTones(c);
    return tones.find((_, k) => k > 0 && (pcSemitone(tones[k]) - pcSemitone(tones[0]) + 12) % 12 >= 6 && (pcSemitone(tones[k]) - pcSemitone(tones[0]) + 12) % 12 <= 8) ?? tones[0];
  };
  const add = (start: number, length: number, pc: PitchClass, near = prev) => {
    const p = placeNear(pc, near, BASS_LO, BASS_HI);
    notes.push({ start, length, pitches: [p] });
    prev = toMidi(p);
  };

  spans.forEach((sp, i) => {
    const c = sp.chord;
    const next = spans[i + 1]?.chord;
    for (const [a, b] of byMeasure(sp.start, sp.end, mt)) {
      const len = b - a;
      if (style === 'roots' || len < group) add(a, len, rootOf(c));
      else if (style === 'eighths') for (let t = a; t < b; t += Math.min(PPQ_HALF, b - t)) add(t, Math.min(PPQ_HALF, b - t), rootOf(c));
      else if (style === 'walking' && walkable) {
        const beats = Math.floor(len / group);
        const tones = chordTones(c);
        const pattern: PitchClass[] = [rootOf(c), tones[1] ?? tones[0], fifthOf(c), tones[3] ?? tones[0]];
        for (let k = 0; k < beats; k++) {
          const t = a + k * group;
          const lastBeatBeforeChange = b === sp.end && k === beats - 1 && next;
          if (lastBeatBeforeChange && k > 0) {
            // Chromatic approach: a half step below (or above) the next chord's root.
            const target = placeNear(rootOf(next!), prev, BASS_LO, BASS_HI);
            const approach = toMidi(target) - 1 >= BASS_LO ? toMidi(target) - 1 : toMidi(target) + 1;
            const p = fromMidi(approach, s.keyFifths);
            notes.push({ start: t, length: group, pitches: [p] });
            prev = approach;
          } else add(t, group, pattern[k % pattern.length], k === 0 ? prev : prev + 2);
        }
        const rest = len - beats * group;
        if (rest > 0) add(a + beats * group, rest, rootOf(c));
      } else {
        // root-fifth (also the fallback for walking in compound meters)
        const groups = Math.floor(len / group);
        const half = Math.max(1, Math.floor(groups / 2)) * group;
        add(a, Math.min(half, len), rootOf(c));
        if (len > half) add(a + half, len - half, fifthOf(c), prev + 5);
      }
    }
  });

  const name = `Bajo – ${BASS_STYLES[style].toLowerCase()}`;
  const r = withPart(s, 'bass', name, notes);
  explanation.push(`${BASS_STYLES[style]}: ${notes.length} notas sobre ${spans.length} acorde(s).`);
  if (style === 'roots') explanation.push('La fundamental en cada tiempo fuerte dice la armonía sin vueltas. Una buena base para aprender una progresión o para baladas lentas.');
  if (style === 'root-fifth') explanation.push('Fundamental en el tiempo fuerte y quinta a mitad de compás: el clásico "en dos" del folk, el country, el tango y el primer rock. La quinta es la nota más estable del acorde después de la fundamental, así que agrega movimiento sin ensuciar la armonía.');
  if (style === 'eighths') explanation.push('Fundamentales repetidas en corcheas: el motor del punk, el grunge y el hard rock. La energía la pone el ritmo, así que la altura se queda en la fundamental.');
  if (style === 'walking') {
    if (!walkable) explanation.push('El walking necesita pulso de negra; en este compás se usó fundamental–quinta.');
    else explanation.push('Walking: fundamental en el 1, después notas del acorde (3ª, 5ª, 7ª), y el último tiempo antes de cada cambio es una aproximación cromática a la fundamental siguiente. Ese tirón de semitono es lo que hace que las líneas de jazz y swing siempre suenen yendo a algún lado.');
  }
  if (spans.some((x) => x.chord.bass)) explanation.push('Los acordes con bajo (por ejemplo C/E) usan la nota de bajo escrita en vez de la fundamental.');
  explanation.push(`Registro entre Mi1 y Re3, yendo a la octava más cercana para que la línea quede fluida. Solo sigue el cifrado; no mira la melodía, así que chequeá que no choque.`);
  return { ...r, explanation };
}

const PPQ_HALF = 480;

// ---------------------------------------------------------------- Guitar comping

export type CompStyle = 'sustained' | 'quarters' | 'offbeats';
export const COMP_STYLES: Record<CompStyle, string> = {
  sustained: 'Acordes sostenidos',
  quarters: 'Rasgueo en cada tiempo',
  offbeats: 'Golpes a contratiempo (reggae / ska / cumbia)',
};

interface Voicing {
  pitches: Pitch[];
  frets: FretPosition[];
}

/**
 * Four-string voicings on D-G-B-E (or three strings G-B-E): every chord tone that defines the
 * quality (root, 3rd or sus, 7th/6th) is present, stretch ≤ 4 frets, no unisons.
 */
export function guitarVoicings(c: ChordSymbol): Voicing[] {
  const tuning = getInstrument('guitar').tuning!;
  const tones = chordTones(c);
  const pcs = tones.map(pcSemitone);
  const required = new Set([pcs[0], pcs[1] ?? pcs[0], ...(pcs.length >= 4 ? [pcs[3]] : [])]);
  const out: Voicing[] = [];
  for (const strings of [[2, 3, 4, 5], [3, 4, 5]]) {
    const open = strings.map((i) => toMidi(tuning[i]));
    const rec = (k: number, frets: number[]) => {
      if (k === strings.length) {
        const fretted = frets.filter((f) => f > 0);
        if (fretted.length && Math.max(...fretted) - Math.min(...fretted) > MAX_SPAN - 1) return;
        const midis = frets.map((f, j) => open[j] + f);
        if (new Set(midis).size !== midis.length) return;
        const have = new Set(midis.map((m) => m % 12));
        for (const r of required) if (!have.has(r)) return;
        const pairs = midis.map((m, j) => {
          const pc = tones[pcs.indexOf(m % 12)];
          const base = toMidi({ ...pc, octave: 0 }) - 12; // midi of pc in octave -1
          const p: Pitch = { ...pc, octave: Math.floor((m - base) / 12) - 1 };
          return { p, f: { string: 6 - strings[j], fret: frets[j] } };
        });
        pairs.sort((a, b) => toMidi(a.p) - toMidi(b.p));
        out.push({ pitches: pairs.map((x) => x.p), frets: pairs.map((x) => x.f) });
        return;
      }
      for (let f = 0; f <= 12; f++) if (pcs.includes((open[k] + f) % 12)) rec(k + 1, [...frets, f]);
    };
    rec(0, []);
    if (out.length) break;
  }
  return out;
}

function voiceLeadingCost(v: Voicing, prev: Voicing | null): number {
  const avgFret = v.frets.reduce((a, f) => a + f.fret, 0) / v.frets.length;
  if (!prev) return Math.abs(avgFret - 5);
  const a = v.pitches.map(toMidi);
  const b = prev.pitches.map(toMidi);
  const n = Math.max(a.length, b.length);
  let cost = 0;
  for (let k = 0; k < n; k++) cost += Math.abs((a[Math.min(k, a.length - 1)] ?? 0) - (b[Math.min(k, b.length - 1)] ?? 0));
  return cost + Math.abs(avgFret - 5) * 0.2;
}

export function arrangeComping(s: Score, style: CompStyle): ArrangeResult {
  const spans = chordSpans(s);
  const mt = measureTicks(s.timeSig);
  const group = beatGroupTicks(s.timeSig);
  const notes: TimedPitches[] = [];
  let prev: Voicing | null = null;
  const used: string[] = [];
  const missing: string[] = [];
  for (const sp of spans) {
    const options = guitarVoicings(sp.chord);
    if (!options.length) {
      missing.push(chordName(sp.chord));
      continue;
    }
    const v: Voicing = options.reduce((best, o) => (voiceLeadingCost(o, prev) < voiceLeadingCost(best, prev) ? o : best));
    prev = v;
    if (used.length < 6) used.push(`${chordName(sp.chord)}: ${v.pitches.map(notaOct).join(' ')} (trastes ${[...v.frets].sort((a, b) => b.string - a.string).map((f) => f.fret).join('-')})`);
    const hit = (start: number, length: number) => notes.push({ start, length, pitches: v.pitches, frets: v.frets });
    for (const [a, b] of byMeasure(sp.start, sp.end, mt)) {
      if (style === 'sustained') {
        hit(a, b - a);
        continue;
      }
      for (let t = a; t < b; ) {
        const groupEnd = Math.min(b, (Math.floor(t / group) + 1) * group);
        const len = groupEnd - t;
        if (style === 'quarters' || len < group) hit(t, len);
        else hit(t + PPQ_HALF, len - PPQ_HALF); // chord on the "and", rest on the beat
        t = groupEnd;
      }
    }
  }
  const r = withPart(s, 'guitar', `Guitarra – ${COMP_STYLES[style].toLowerCase()}`, notes, true);
  const explanation = [
    `${COMP_STYLES[style]} sobre ${spans.length} acorde(s), en las cuatro primeras cuerdas (Re-Sol-Si-Mi), con tablatura.`,
    'Cada voicing se elige para moverse lo menos posible desde el anterior (conducción de voces), así los acordes se enlazan suave en vez de saltar por el mástil. La quinta se puede omitir; la fundamental, la 3ª (o la nota sus) y la 7ª/6ª se mantienen siempre porque definen el tipo de acorde.',
    `Voicings: ${used.join(' · ')}${spans.length > used.length ? ' …' : ''}`,
  ];
  if (style === 'offbeats') explanation.push('Golpes a contratiempo: silencio en el tiempo y un acorde corto en el "y". Ese desplazamiento es el corazón de la guitarra de reggae, ska y cumbia; tocalos cortos (apagando con la palma o con la mano izquierda).');
  if (missing.length) explanation.push(`No se encontró un voicing de 4 trastes para: ${missing.join(', ')}. Esos tramos quedaron vacíos.`);
  return { ...r, explanation };
}

// ---------------------------------------------------------------- Adapt a part for another instrument

export function adaptPart(s: Score, sourcePartId: string, instrumentId: string): ArrangeResult {
  const src = s.parts.find((p) => p.id === sourcePartId);
  if (!src) throw new EditError('Elegí una parte para adaptar');
  const inst = getInstrument(instrumentId);
  const notes = src.measures.flatMap((m) => m.events).filter((e): e is NoteEvent => e.kind === 'note');
  if (!notes.length) throw new EditError(`${src.name} no tiene notas para adaptar`);
  const count = (k: number) => notes.reduce((a, n) => a + n.pitches.filter((p) => inRange(instrumentId, { ...p, octave: p.octave + k })).length, 0);
  const total = notes.reduce((a, n) => a + n.pitches.length, 0);
  let best = 0;
  for (const k of [0, -1, 1, -2, 2, -3, 3]) if (count(k) > count(best)) best = k;
  let score = addPart(s, instrumentId);
  const part = score.parts.at(-1)!;
  const measures = src.measures.map((m) => ({
    id: newId('m'),
    events: m.events.map((e) => {
      if (e.kind === 'rest') return { ...e, id: newId('r') };
      const { frets: _f, ...n } = e;
      return { ...n, id: newId('n'), pitches: e.pitches.map((p) => ({ ...p, octave: p.octave + best })) };
    }),
  }));
  score = { ...score, parts: score.parts.map((p) => (p.id === part.id ? { ...p, name: `${inst.name} (de ${src.name})`, measures } : p)) };
  const fit = count(best);
  const shift = best === 0 ? 'en la misma octava' : `movida ${Math.abs(best)} octava${Math.abs(best) > 1 ? 's' : ''} hacia ${best > 0 ? 'arriba' : 'abajo'}`;
  const explanation = [
    `${src.name} copiada a ${inst.name}, ${shift}: ${fit} de ${total} notas entran en el registro de ${inst.name.toLowerCase()} (${notaOct(inst.range.low)}–${notaOct(inst.range.high)}).`,
    'Transportar por octavas deja la melodía intacta; gana la octava con más notas dentro del registro y, si empatan, el desplazamiento más chico.',
  ];
  if (fit < total) explanation.push(`${total - fit} nota(s) quedan fuera de registro (en rojo). Opciones: mover solo esa frase una octava o reescribir el pasaje. El panel Revisión las lista.`);
  return { score, partId: part.id, explanation };
}
