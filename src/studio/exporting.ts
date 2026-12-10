/**
 * Exports built from decoded audio: a stereo mixdown, and a bundle (ZIP) with the REAPER project,
 * the source recordings as WAV, one stem per track and the mixdown.
 */
import { SourceAudio, renderMix } from './mix';
import { toRpp } from './reaper';
import { StudioSession, sessionEnd } from './session';
import { BitDepth, encodeWav, peakDbfs } from './wav';
import { zip } from './zip';

export interface MixExport { wav: Uint8Array<ArrayBuffer>; peakDb: number; clipped: number; seconds: number }

/** The range an export covers: the loop region if there is one and `useLoop`, else 0 → end of the last clip */
export function exportRange(s: StudioSession, useLoop: boolean): { from: number; to: number } {
  if (useLoop && s.loop) return { from: s.loop.start, to: s.loop.end };
  const end = sessionEnd(s);
  if (end <= 0) throw new Error('La sesión no tiene clips para exportar');
  return { from: 0, to: end };
}

export function exportMix(s: StudioSession, sources: Map<string, SourceAudio>, sampleRate: number, bits: BitDepth, range: { from: number; to: number }): MixExport {
  const ch = renderMix(s, sources, { ...range, sampleRate, master: true });
  const { bytes, clipped } = encodeWav(ch, sampleRate, bits);
  return { wav: bytes, peakDb: peakDbfs(ch), clipped, seconds: range.to - range.from };
}

const fileSafe = (x: string) => (x || 'sin nombre').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'sin nombre';

export interface BundleFile { name: string; bytes: number }

/** ZIP for REAPER or any DAW. Stems are full-length (from 0), with track volume and pan, ignoring mute/solo and the master fader. */
export function exportBundle(s: StudioSession, sources: Map<string, SourceAudio>, titles: Map<string, string>, sampleRate: number, bits: BitDepth): { zip: Uint8Array<ArrayBuffer>; files: BundleFile[] } {
  const base = fileSafe(s.title);
  const media = new Map<string, string>();
  const entries: { name: string; data: Uint8Array }[] = [];
  const used = new Set(s.tracks.flatMap((t) => t.clips.map((c) => c.takeId)));
  for (const id of used) {
    const src = sources.get(id);
    if (!src) continue;
    const name = `media/${fileSafe(titles.get(id) ?? id)} (${id.slice(-6)}).wav`;
    media.set(id, name);
    entries.push({ name, data: encodeWav(src.channels, src.sampleRate, bits).bytes });
  }
  const end = sessionEnd(s);
  s.tracks.forEach((t, i) => {
    if (!t.clips.length) return;
    const ch = renderMix(s, sources, { from: 0, to: end, sampleRate, trackIds: [t.id], ignoreMuteSolo: true });
    entries.push({ name: `stems/${String(i + 1).padStart(2, '0')} ${fileSafe(t.name)}.wav`, data: encodeWav(ch, sampleRate, bits).bytes });
  });
  entries.push({ name: `${base} - mezcla.wav`, data: exportMix(s, sources, sampleRate, bits, { from: 0, to: end }).wav });
  entries.unshift({ name: `${base}.rpp`, data: new TextEncoder().encode(toRpp(s, media)) });
  return { zip: zip(entries), files: entries.map((e) => ({ name: e.name, bytes: e.data.length })) };
}
