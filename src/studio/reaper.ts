/**
 * REAPER project (.RPP) for a studio session (TD-007 bridge): one track per studio track, one item
 * per clip pass, each pointing at the clip's source audio exported as WAV next to the project.
 * Written from the documented RPP text format; it has not been opened in a real REAPER here
 * (see STATUS), so the export also includes rendered stems that any DAW can import.
 */
import { dbToGain } from './mix';
import { StudioSession } from './session';

const q = (s: string) => `"${s.replace(/"/g, "'").replace(/[\r\n]+/g, ' ')}"`;
const n = (x: number) => String(Math.round(x * 1e6) / 1e6);

/** `media` maps a take id to its file path relative to the .RPP (e.g. "media/take-1.wav"). */
export function toRpp(s: StudioSession, media: Map<string, string>): string {
  const L: string[] = [];
  const out = (depth: number, line: string) => L.push('  '.repeat(depth) + line);
  out(0, `<REAPER_PROJECT 0.1 "6.0" ${Math.floor(s.updatedAt / 1000)}`);
  out(1, `TEMPO ${n(s.bpm)} ${s.beatsPerBar} 4`);
  out(1, `MASTER_VOLUME ${n(dbToGain(s.masterDb))} 0 -1 -1 1`);
  if (s.loop) {
    out(1, 'LOOP 1');
    out(1, `SELECTION ${n(s.loop.start)} ${n(s.loop.end)}`);
  }
  for (const t of s.tracks) {
    out(1, '<TRACK');
    out(2, `NAME ${q(t.name)}`);
    out(2, `VOLPAN ${n(dbToGain(t.volumeDb))} ${n(t.pan)} -1 -1 1`);
    out(2, `MUTESOLO ${t.mute ? 1 : 0} ${t.solo ? 2 : 0} 0`);
    out(2, 'NCHAN 2');
    for (const c of t.clips) {
      const file = media.get(c.takeId);
      if (!file) continue;
      for (let i = 0; i < c.loops; i++) {
        out(2, '<ITEM');
        out(3, `POSITION ${n(c.start + i * c.length)}`);
        out(3, 'SNAPOFFS 0');
        out(3, `LENGTH ${n(c.length)}`);
        out(3, 'LOOP 0');
        out(3, `FADEIN 0 ${n(i === 0 ? Math.min(c.fadeIn, c.length) : 0)} 0 0 0 0 0`);
        out(3, `FADEOUT 0 ${n(i === c.loops - 1 ? Math.min(c.fadeOut, c.length) : 0)} 0 0 0 0 0`);
        out(3, 'MUTE 0 0');
        out(3, `NAME ${q(c.loops > 1 ? `${c.name} (${i + 1}/${c.loops})` : c.name)}`);
        out(3, `VOLPAN ${n(dbToGain(c.gainDb))} 0 1 -1`);
        out(3, `SOFFS ${n(c.offset)}`);
        out(3, 'PLAYRATE 1 1 0 -1 0 0.0025');
        out(3, 'CHANMODE 0');
        out(3, '<SOURCE WAVE');
        out(4, `FILE ${q(file)}`);
        out(3, '>');
        out(2, '>');
      }
    }
    out(1, '>');
  }
  out(0, '>');
  return L.join('\n') + '\n';
}
