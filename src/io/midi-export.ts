import { Midi } from '@tonejs/midi';
import { PPQ } from '../domain/duration';
import { getInstrument } from '../domain/instruments';
import { Score } from '../domain/score';
import { buildTimeline } from '../domain/timeline';

/** Standard MIDI File (type 1), one track per part, built from the shared timeline. */
export function toMidiFile(score: Score): Uint8Array<ArrayBuffer> {
  const midi = new Midi();
  midi.header.setTempo(score.tempoBpm);
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: [score.timeSig.beats, score.timeSig.beatType] });
  midi.header.keySignatures.push({ ticks: 0, key: 'C', scale: score.mode }); // sharps/flats patched below
  midi.header.name = score.title;
  // @tonejs/midi uses its own PPQ (480). Scale our ticks.
  const scale = midi.header.ppq / PPQ;
  const tl = buildTimeline(score);
  score.parts.forEach((p, i) => {
    const track = midi.addTrack();
    track.name = p.name;
    track.channel = i >= 9 ? i + 1 : i; // skip drum channel 10
    track.instrument.number = getInstrument(p.instrumentId).midiProgram;
    for (const n of tl.notes.filter((x) => x.partId === p.id)) {
      track.addNote({ midi: n.midi, ticks: Math.round(n.startTick * scale), durationTicks: Math.round(n.durationTicks * scale), velocity: n.velocity });
    }
  });
  return patchKeySignature(new Uint8Array(midi.toArray()), score.keyFifths);
}

/**
 * @tonejs/midi 2.0.28 encodes the key-signature byte as (index + 7) instead of the signed number of
 * sharps/flats, producing invalid files (e.g. D major → 16). Its decoder is correct. We write the
 * correct signed byte into every key-signature meta event (FF 59 02 sf mi).
 */
export function patchKeySignature(bytes: Uint8Array<ArrayBuffer>, fifths: number): Uint8Array<ArrayBuffer> {
  for (let i = 0; i + 4 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0x59 && bytes[i + 2] === 0x02) bytes[i + 3] = fifths & 0xff;
  }
  return bytes;
}
