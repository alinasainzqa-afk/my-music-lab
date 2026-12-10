/**
 * Standard MIDI File → Score, as a DRAFT (TD-010). MIDI has no notation: note spelling, rhythm
 * notation and voices are inferred. Everything approximated is reported in `warnings`, and the
 * `onGridPercent` measure says how much quantization changed the timing.
 */
import { Midi } from '@tonejs/midi';
import { measuresFromTimed } from '../domain/build';
import { PPQ, measureTicks } from '../domain/duration';
import { INSTRUMENTS } from '../domain/instruments';
import { fromMidi } from '../domain/pitch';
import { Part, Score, newId } from '../domain/score';

export interface MidiImportOptions {
  /** Quantization grid */
  grid: 'eighth' | '16th';
}

export interface MidiImportResult {
  score: Score;
  warnings: string[];
  /** Share of note onsets that were already within 10% of the grid before quantizing (0–100) */
  onGridPercent: number;
}

const KEY_FIFTHS: Record<string, number> = {
  Cb: -7, Gb: -6, Db: -5, Ab: -4, Eb: -3, Bb: -2, F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7,
};

function guessInstrument(program: number, name: string, medianMidi: number): { id: string; guessed: boolean } {
  const n = name.toLowerCase();
  if (/viol[ií]n|fiddle/.test(n) || program === 40) return { id: 'violin', guessed: false };
  if (/bass|bajo/.test(n) || (program >= 32 && program <= 39)) return { id: 'bass', guessed: false };
  if (/guit/.test(n) || (program >= 24 && program <= 31)) return { id: 'guitar', guessed: false };
  if (/melodica|mel[oó]dica|harmonica/.test(n) || program === 22) return { id: 'melodica', guessed: false };
  if (medianMidi < 48) return { id: 'bass', guessed: true };
  return { id: 'violin', guessed: true };
}

export function fromMidiFile(bytes: Uint8Array, title: string, opts: MidiImportOptions = { grid: '16th' }): MidiImportResult {
  const midi = new Midi(bytes);
  const warnings: string[] = [];
  const grid = opts.grid === 'eighth' ? PPQ / 2 : PPQ / 4;
  const scale = PPQ / midi.header.ppq;

  const tempos = midi.header.tempos;
  const tempoBpm = Math.round(tempos[0]?.bpm ?? 120);
  if (new Set(tempos.map((t) => Math.round(t.bpm))).size > 1) warnings.push(`El archivo cambia de tempo ${tempos.length - 1} vez/veces; se conserva solo el primero (${tempoBpm} BPM)`);

  const ts0 = midi.header.timeSignatures[0]?.timeSignature ?? [4, 4];
  const timeSig = { beats: ts0[0], beatType: ts0[1] };
  if (![2, 4, 8, 16].includes(timeSig.beatType)) {
    warnings.push(`Compás poco habitual ${ts0[0]}/${ts0[1]} reemplazado por 4/4`);
    Object.assign(timeSig, { beats: 4, beatType: 4 });
  }
  if (midi.header.timeSignatures.length > 1) warnings.push('Se ignoran los cambios de compás dentro del archivo (los cambios por compás están planeados)');

  const ks = midi.header.keySignatures[0];
  let keyFifths = 0;
  let mode: 'major' | 'minor' = 'major';
  if (ks?.key) {
    mode = ks.scale === 'minor' ? 'minor' : 'major';
    // @tonejs/midi reports the key-signature *of the major key* by number of sharps/flats; minor keys share it.
    keyFifths = KEY_FIFTHS[ks.key.replace('♭', 'b').replace('♯', '#')] ?? 0;
  } else warnings.push(ks ? 'Armadura inválida en el archivo: se asumió Do mayor (las alteraciones pueden quedar mal escritas)' : 'El archivo no tiene armadura: se asumió Do mayor (las alteraciones pueden quedar mal escritas)');

  const q = (t: number) => Math.round((t * scale) / grid) * grid;
  let total = 0;
  let onGrid = 0;
  let truncated = 0;
  const mt = measureTicks(timeSig);
  const tracks: { name: string; program: number; notes: { start: number; length: number; midis: number[] }[]; median: number }[] = [];

  for (const tr of midi.tracks) {
    if (!tr.notes.length) continue;
    if (tr.channel === 9) {
      warnings.push(`Pista de batería "${tr.name || 'batería'}" omitida (la notación de percusión está planeada)`);
      continue;
    }
    const groups = new Map<number, { length: number; midis: number[] }>();
    for (const n of tr.notes) {
      total++;
      const raw = n.ticks * scale;
      if (Math.abs(raw - Math.round(raw / grid) * grid) <= grid * 0.1) onGrid++;
      const start = q(n.ticks);
      const length = Math.max(grid, q(n.ticks + n.durationTicks) - start);
      const g = groups.get(start);
      if (g) {
        g.length = Math.max(g.length, length);
        if (!g.midis.includes(n.midi)) g.midis.push(n.midi);
      } else groups.set(start, { length, midis: [n.midi] });
    }
    const notes = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([start, g]) => ({ start, length: g.length, midis: g.midis.sort((a, b) => a - b) }));
    notes.forEach((n, i) => {
      const next = notes[i + 1];
      if (next && n.start + n.length > next.start) {
        if (n.start + n.length - next.start > grid) truncated++;
        n.length = next.start - n.start;
      }
    });
    const all = notes.flatMap((n) => n.midis).sort((a, b) => a - b);
    tracks.push({ name: tr.name || tr.instrument.name || `Track ${tracks.length + 1}`, program: tr.instrument.number, notes, median: all[Math.floor(all.length / 2)] });
  }
  if (!tracks.length) throw new Error('El archivo MIDI no tiene notas con altura');
  if (truncated) warnings.push(`${truncated} nota(s) superpuestas se acortaron: solo se admite una voz por parte, así que las líneas independientes de una pista se unieron`);

  const end = Math.max(...tracks.flatMap((t) => t.notes.map((n) => n.start + n.length)));
  const measureCount = Math.max(1, Math.ceil(end / mt));
  const parts: Part[] = tracks.map((t) => {
    const inst = guessInstrument(t.program, t.name, t.median);
    if (inst.guessed) warnings.push(`"${t.name}" asignada a ${INSTRUMENTS[inst.id].name} por su registro`);
    const measures = measuresFromTimed(
      t.notes.map((n) => ({ start: n.start, length: n.length, pitches: n.midis.map((m) => fromMidi(m, keyFifths)) })),
      measureCount,
      timeSig,
    );
    return { id: newId('p'), instrumentId: inst.id, name: t.name, measures, volume: 0.8, pan: 0, muted: false, solo: false };
  });

  const onGridPercent = total ? Math.round((onGrid / total) * 100) : 100;
  warnings.unshift(
    `Transcripción borrador: cuantizada a ${opts.grid === 'eighth' ? 'corcheas' : 'semicorcheas'}; el ${onGridPercent}% de los ataques cayó a menos del 10% de una línea de la grilla (así que el ritmo cambió poco). Los grupos irregulares, el swing y el timing expresivo son aproximados, y la escritura de las notas sigue la armadura.`,
  );
  return { score: { id: newId('s'), title, composer: '', tempoBpm, keyFifths, mode, timeSig, parts }, warnings, onGridPercent };
}
