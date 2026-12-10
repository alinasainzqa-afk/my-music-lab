import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { calibrationClicks, estimateLatency } from '../src/studio/latency';
import { PlayEvent, SourceAudio, computePeaks, dbToGain, envAt, fadeEnvelope, planSession, renderMix, sliceEnv, stereoPan, trackGains, windowPlan } from '../src/studio/mix';
import { toRpp } from '../src/studio/reaper';
import {
  StudioSession, addClip, addTrack, clipEnd, createSession, deleteClip, duplicateClip, findClip, moveClip, removeTrack, sessionEnd,
  setClip, setLoopRegion, setLoops, setTrack, snap, splitClip, trimEnd, trimStart, validateSession,
} from '../src/studio/session';
import { encodeWav, peakDbfs } from '../src/studio/wav';
import { crc32, zip } from '../src/studio/zip';

const SR = 1000; // a low sample rate keeps the arithmetic readable
const take = (id: string, durationSec: number) => ({ id, title: id, durationSec });

function withClip(dur = 4, start = 1): { s: StudioSession; id: string } {
  const s0 = createSession('T', 120);
  const { session, clipId } = addClip(s0, s0.tracks[0].id, take('a', dur), start);
  return { s: session, id: clipId };
}

/** What source sample sounds at timeline time t on a track (null = silence). Independent of how clips are cut. */
function sourceAt(events: PlayEvent[], trackId: string, t: number) {
  const e = events.find((x) => x.trackId === trackId && t >= x.when - 1e-9 && t < x.when + x.duration - 1e-9);
  return e ? { take: e.takeId, pos: Math.round((e.offset + t - e.when) * 1e6) / 1e6, gain: Math.round(e.gain * envAt(e.env, t - e.when) * 1e6) / 1e6 } : null;
}
const samples = (s: StudioSession, step = 0.05) => {
  const ev = planSession(s);
  return Array.from({ length: Math.ceil(sessionEnd(s) / step) + 2 }, (_, i) => s.tracks.map((t) => sourceAt(ev, t.id, i * step)));
};

describe('studio session editing', () => {
  it('adds, moves across tracks and deletes clips', () => {
    let { s, id } = withClip();
    expect(clipEnd(findClip(s, id).clip)).toBe(5);
    s = addTrack(s);
    s = moveClip(s, id, -3, s.tracks[1].id);
    expect(s.tracks[0].clips).toHaveLength(0);
    expect(s.tracks[1].clips[0]).toMatchObject({ id, start: 0 });
    s = deleteClip(s, id);
    expect(sessionEnd(s)).toBe(0);
    expect(() => removeTrack(removeTrack(s, s.tracks[1].id), s.tracks[0].id)).toThrow(/al menos una pista/);
  });

  it('trimming the left edge keeps the audio in place, within the source and the timeline', () => {
    const { s, id } = withClip(4, 1);
    const t = trimStart(s, id, 1.5);
    expect(findClip(t, id).clip).toMatchObject({ start: 1.5, offset: 0.5, length: 3.5 });
    // the audio under the remaining region is unchanged
    const before = planSession(s), after = planSession(t);
    for (const x of [1.6, 2, 4.9]) expect(sourceAt(after, s.tracks[0].id, x)).toEqual(sourceAt(before, s.tracks[0].id, x));
    // cannot reveal audio before the source starts
    expect(findClip(trimStart(t, id, 0), id).clip).toMatchObject({ start: 1, offset: 0, length: 4 });
    // nor shrink below the minimum
    expect(findClip(trimStart(s, id, 10), id).clip.length).toBeCloseTo(0.05);
    // nor go before 0 on the timeline
    const late = trimStart(moveClip(trimStart(s, id, 3), id, 0.5), id, -5); // region [2, 4) of the source placed at 0.5
    expect(findClip(late, id).clip).toMatchObject({ start: 0, offset: 1.5, length: 2.5 });
  });

  it('trimming the right edge stops at the end of the source', () => {
    const { s, id } = withClip(4);
    expect(findClip(trimEnd(s, id, 2, 4), id).clip.length).toBe(2);
    expect(findClip(trimEnd(trimStart(s, id, 2), id, 10, 4), id).clip.length).toBe(3);
  });

  it('splitting keeps every sample where it was', () => {
    let { s, id } = withClip(4, 1);
    s = setClip(s, id, { fadeIn: 0.5, fadeOut: 0.5, gainDb: -6 });
    const before = samples(s);
    const { session, rightId } = splitClip(s, id, 2.25);
    expect(findClip(session, rightId).clip).toMatchObject({ start: 2.25, offset: 1.25, length: 2.75, fadeIn: 0, fadeOut: 0.5 });
    expect(findClip(session, id).clip).toMatchObject({ length: 1.25, fadeIn: 0.5, fadeOut: 0 });
    expect(samples(session)).toEqual(before);
    expect(() => splitClip(s, id, 0.5)).toThrow(/dentro del clip/);
    expect(() => splitClip(setLoops(s, id, 2), id, 2)).toThrow(/una sola pasada/);
  });

  it('loops repeat the trimmed region back to back; duplicates go after the last pass', () => {
    let { s, id } = withClip(4, 0);
    s = trimEnd(trimStart(s, id, 1), id, 1, 4); // region [1, 2) of the source at t=1
    s = setLoops(s, id, 3);
    const ev = planSession(s);
    expect(ev.map((e) => [e.when, e.offset, e.duration])).toEqual([[1, 1, 1], [2, 1, 1], [3, 1, 1]]);
    expect(setLoops(s, id, 999).tracks[0].clips[0].loops).toBe(64);
    const d = duplicateClip(s, id);
    expect(findClip(d.session, d.clipId).clip.start).toBe(4);
  });

  it('fades span the whole looped clip and never overlap', () => {
    let { s, id } = withClip(2, 0);
    s = setLoops(s, id, 2);
    s = setClip(s, id, { fadeIn: 3, fadeOut: 3 });
    expect(findClip(s, id).clip).toMatchObject({ fadeIn: 3, fadeOut: 1 });
    const ev = planSession(s);
    expect(envAt(ev[0].env, 0)).toBe(0);
    expect(envAt(ev[0].env, 1.5)).toBeCloseTo(0.5);
    expect(envAt(ev[1].env, 0)).toBeCloseTo(2 / 3); // continuous across the loop boundary
    expect(envAt(ev[1].env, 1)).toBeCloseTo(1);
    expect(envAt(ev[1].env, 2)).toBe(0);
  });

  it('snaps to the beat grid, clamps mixer values and validates sources', () => {
    const s = createSession('T', 120); // beat = 0.5 s
    expect(snap(1.26, s)).toBe(1.5);
    expect(snap(1.26, s, 0.5)).toBe(1.25);
    expect(snap(-1, s)).toBe(0);
    const t = setTrack(s, s.tracks[0].id, { volumeDb: 40, pan: -3, name: '  ' });
    expect(t.tracks[0]).toMatchObject({ volumeDb: 12, pan: -1, name: 'Pista 1' });
    expect(setLoopRegion(s, { start: 4, end: 2 }).loop).toEqual({ start: 2, end: 4 });
    const { s: c } = withClip(4);
    expect(validateSession(c, new Map())[0]).toMatchObject({ level: 'error' });
    expect(validateSession(c, new Map([['a', { durationSec: 3 }]]))[0].message).toMatch(/más audio/);
    expect(validateSession(c, new Map([['a', { durationSec: 4 }]]))).toEqual([]);
  });
});

describe('mix', () => {
  it('pan law follows Web Audio StereoPanner: centre passes both sides, hard pan folds into one', () => {
    expect(stereoPan(0).map((x) => +x.toFixed(6))).toEqual([1, 0, 1, 0]);
    expect(stereoPan(-1).map((x) => +x.toFixed(6))).toEqual([1, 1, 0, 0]);
    expect(stereoPan(1).map((x) => +x.toFixed(6))).toEqual([0, 0, 1, 1]);
    const [ll, rl, rr] = stereoPan(-0.5);
    expect(ll).toBe(1);
    expect(rl ** 2 + rr ** 2).toBeCloseTo(1); // the right side's power is preserved, split between both outputs
  });

  it('solo wins over mute; muted and non-soloed tracks are silent', () => {
    let s = addTrack(addTrack(createSession()));
    const [a, b, c] = s.tracks.map((t) => t.id);
    s = setTrack(s, a, { volumeDb: -6 });
    expect(trackGains(s).get(a)!.gain).toBeCloseTo(0.501, 3);
    s = setTrack(setTrack(s, b, { solo: true }), c, { mute: true });
    expect([...trackGains(s).values()].map((x) => x.gain)).toEqual([0, 1, 0]);
    expect(dbToGain(-60)).toBe(0);
  });

  it('windowing a plan keeps the source mapping and the envelope', () => {
    let { s, id } = withClip(4, 1);
    s = setClip(setLoops(s, id, 2), id, { fadeIn: 2, fadeOut: 1 });
    const full = planSession(s);
    const w = windowPlan(full, 2.5, 7.5);
    expect(w.map((e) => [e.when, e.offset, e.duration])).toEqual([[2.5, 1.5, 2.5], [5, 0, 2.5]]);
    for (const t of [2.5, 3, 4.99, 5, 6, 7.4]) expect(sourceAt(w, s.tracks[0].id, t)).toEqual(sourceAt(full, s.tracks[0].id, t));
    expect(fadeEnvelope(4, 0, 0)).toEqual([[0, 1], [4, 1]]);
    expect(sliceEnv([[0, 0], [2, 1]], 1, 3)).toEqual([[0, 0.5], [1, 1], [2, 1]]);
  });

  it('renders the exact samples: position, loop, clip gain, fade, track gain, pan and master', () => {
    const ramp = new Float32Array(SR * 2).map((_, i) => i / (SR * 2)); // 2 s mono ramp 0 → 1
    const src = new Map<string, SourceAudio>([['a', { sampleRate: SR, channels: [ramp] }]]);
    let { s, id } = withClip(2, 0.5);
    s = trimEnd(trimStart(s, id, 1), id, 0.5, 2); // plays source [0.5, 1) at t = 1
    s = setLoops(s, id, 2);
    const [L, R] = renderMix(s, src, { from: 0, to: 3, sampleRate: SR, master: true });
    expect(L.length).toBe(3 * SR);
    expect(L[999]).toBe(0);
    expect(L[1000]).toBeCloseTo(ramp[500], 6);
    expect(L[1499]).toBeCloseTo(ramp[999], 6);
    expect(L[1500]).toBeCloseTo(ramp[500], 6); // second pass starts again at the region start
    expect(L[2000]).toBe(0);
    expect(R[1200]).toBeCloseTo(L[1200], 6); // mono, centre: equal on both sides

    s = setClip(s, id, { gainDb: -6, fadeIn: 0.5 });
    s = setTrack(s, s.tracks[0].id, { pan: 1, volumeDb: -6 });
    s = { ...s, masterDb: -6 };
    const [L2, R2] = renderMix(s, src, { from: 0, to: 3, sampleRate: SR, master: true });
    const g = dbToGain(-6) ** 3;
    expect(L2[1250]).toBeCloseTo(0); // hard right: nothing on the left
    expect(R2[1250]).toBeCloseTo(ramp[750] * 0.5 * g * 2, 5); // half-way through the fade; mono folds L+R into R
    expect(R2[1600]).toBeCloseTo(ramp[600] * g * 2, 5);

    // stems ignore mute and the master fader when asked; windows start mid-clip
    const muted = setTrack(s, s.tracks[0].id, { mute: true });
    expect(renderMix(muted, src, { from: 0, to: 3, sampleRate: SR })[1].some((x) => x !== 0)).toBe(false);
    const [, stem] = renderMix(muted, src, { from: 1.6, to: 2, sampleRate: SR, ignoreMuteSolo: true, trackIds: [s.tracks[0].id] });
    expect(stem[0]).toBeCloseTo(ramp[600] * dbToGain(-6) ** 2 * 2, 5);
    expect(() => renderMix(s, new Map([['a', { sampleRate: 44100, channels: [ramp] }]]), { from: 0, to: 3, sampleRate: SR })).toThrow(/Hz/);
  });

  it('waveform peaks are per bucket', () => {
    expect(Array.from(computePeaks(new Float32Array([0.1, -0.5, 0.2, 0.3, -0.9]), 2))).toEqual([0.5, 0.30000001192092896, 0.8999999761581421]);
  });
});

describe('export formats', () => {
  it('writes a valid 16- and 24-bit PCM WAV and reports clipping', () => {
    const { bytes, clipped } = encodeWav([new Float32Array([0, 1, -1, 0.5]), new Float32Array([0, -0.5, 2, 0])], 48000, 16);
    const v = new DataView(bytes.buffer);
    const tag = (o: number) => String.fromCharCode(...bytes.subarray(o, o + 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect([v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([1, 2, 48000, 16, 16]);
    expect(v.getUint32(4, true)).toBe(bytes.length - 8);
    expect([v.getInt16(48, true), v.getInt16(50, true), v.getInt16(52, true), v.getInt16(54, true)]).toEqual([32767, -16384, -32768, 32767]); // frames 1 and 2, interleaved L R
    expect(clipped).toBe(1);
    const w24 = encodeWav([new Float32Array([-1, 0.5])], 44100, 24).bytes;
    const s24 = (o: number) => ((w24[o] | (w24[o + 1] << 8) | (w24[o + 2] << 16)) << 8) >> 8;
    expect([s24(44), s24(47)]).toEqual([-8388608, 4194304]);
    expect(peakDbfs([new Float32Array([0.5, -0.25])])).toBeCloseTo(-6.02, 2);
  });

  it('zips files that a standard reader can locate and check', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const files = [{ name: 'sesión.rpp', data: new TextEncoder().encode('hola') }, { name: 'media/a.wav', data: new Uint8Array([1, 2, 3]) }];
    const z = zip(files, new Date(2026, 11, 10, 18, 30, 4));
    const v = new DataView(z.buffer);
    const eocd = z.length - 22;
    expect(v.getUint32(eocd, true)).toBe(0x06054b50);
    expect(v.getUint16(eocd + 10, true)).toBe(2);
    let p = v.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    for (const f of files) {
      expect(v.getUint32(p, true)).toBe(0x02014b50);
      const nameLen = v.getUint16(p + 28, true);
      expect(dec.decode(z.subarray(p + 46, p + 46 + nameLen))).toBe(f.name);
      const local = v.getUint32(p + 42, true);
      expect(v.getUint32(local, true)).toBe(0x04034b50);
      const lnl = v.getUint16(local + 26, true);
      const data = z.subarray(local + 30 + lnl, local + 30 + lnl + v.getUint32(local + 18, true));
      expect(Array.from(data)).toEqual(Array.from(f.data));
      expect(v.getUint32(p + 16, true)).toBe(crc32(data));
      p += 46 + nameLen;
    }
  });

  it('REAPER project: tracks, mixer, one item per loop pass with fades at the ends', () => {
    let { s, id } = withClip(4, 1);
    s = setClip(setLoops(trimEnd(s, id, 2, 4), id, 2), id, { fadeIn: 0.25, fadeOut: 0.5, gainDb: -6, name: 'Violín "A"' });
    s = setTrack(s, s.tracks[0].id, { name: 'Violín', pan: -0.5, mute: true });
    s = setLoopRegion(s, { start: 1, end: 5 });
    const rpp = toRpp(s, new Map([['a', 'media/a.wav']]));
    expect(rpp.startsWith('<REAPER_PROJECT 0.1')).toBe(true);
    expect(rpp).toContain('TEMPO 120 4 4');
    expect(rpp).toContain('NAME "Violín"');
    expect(rpp).toContain('VOLPAN 1 -0.5 -1 -1 1');
    expect(rpp).toContain('MUTESOLO 1 0 0');
    expect(rpp.match(/<ITEM/g)).toHaveLength(2);
    expect(rpp).toMatch(/POSITION 1\n[\s\S]*POSITION 3\n/);
    expect(rpp).toContain("NAME \"Violín 'A' (1/2)\"");
    expect(rpp).toMatch(/FADEIN 0 0.25 [\s\S]*FADEOUT 0 0 [\s\S]*FADEIN 0 0 [\s\S]*FADEOUT 0 0.5 /);
    expect(rpp).toContain('FILE "media/a.wav"');
    expect(rpp).toContain('SELECTION 1 5');
    // balanced blocks
    expect(rpp.split('\n').filter((l) => l.trim().startsWith('<')).length).toBe(rpp.split('\n').filter((l) => l.trim() === '>').length);
  });
});

describe('latency calibration', () => {
  const sr = 48000;
  function recording(latencySamples: number, opts: { noise?: number; clickLevel?: number; jitter?: number; drop?: number } = {}) {
    const clicks = calibrationClicks(sr);
    const rec = new Float32Array(sr * 5);
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < rec.length; i++) rec[i] = rnd() * (opts.noise ?? 0.002);
    clicks.forEach((c, k) => {
      if (k < (opts.drop ?? 0)) return;
      const at = c + latencySamples + (k % 2 ? opts.jitter ?? 0 : 0);
      for (let i = 0; i < 200; i++) rec[at + i] += (opts.clickLevel ?? 0.5) * Math.exp(-i / 40) * Math.sin(i * 0.9 + 0.5);
    });
    return { rec, clicks };
  }

  it('finds the round-trip delay to within a fraction of a millisecond', () => {
    const { rec, clicks } = recording(Math.round(0.0234 * sr));
    const r = estimateLatency(rec, sr, clicks);
    expect(Math.abs(r.ms - 23.4)).toBeLessThan(0.3);
    expect(r).toMatchObject({ detected: 8, total: 8 });
  });

  it('refuses silence, missing clicks and unstable measurements instead of guessing', () => {
    expect(() => estimateLatency(new Float32Array(sr * 5), sr, calibrationClicks(sr))).toThrow(/No se escuchó/);
    const few = recording(1000, { drop: 5 });
    expect(() => estimateLatency(few.rec, sr, few.clicks)).toThrow(/3 de 8/);
    const shaky = recording(1000, { jitter: 600 });
    expect(() => estimateLatency(shaky.rec, sr, shaky.clicks)).toThrow(/no fue estable/);
  });
});

describe('bundle export and persistence', () => {
  it('the bundle holds the project, each source once, a stem per track with clips, and the mixdown', async () => {
    const { exportBundle, exportRange } = await import('../src/studio/exporting');
    let { s, id } = withClip(1, 0);
    s = addTrack(s, 'Vacía');
    s = duplicateClip(s, id).session; // same source twice
    const src = new Map<string, SourceAudio>([['a', { sampleRate: SR, channels: [new Float32Array(SR).fill(0.25)] }]]);
    const b = exportBundle({ ...s, title: 'Mi tema' }, src, new Map([['a', 'Toma: 1/2']]), SR, 16);
    expect(b.files.map((f) => f.name)).toEqual(['Mi tema.rpp', 'media/Toma 12 (a).wav', 'stems/01 Pista 1.wav', 'Mi tema - mezcla.wav']);
    expect(exportRange(s, false)).toEqual({ from: 0, to: 2 });
    expect(() => exportRange(createSession(), false)).toThrow(/no tiene clips/);
  });

  it('sessions are saved, backed up with their recordings, and protect the recordings they use', async () => {
    const { CreativeRepository, MusicLabDB, ProjectRepository, StudioRepository } = await import('../src/persistence/db');
    const db = new MusicLabDB(`studio-${Math.random()}`);
    const creative = new CreativeRepository(db);
    const studio = new StudioRepository(db);
    const take = await creative.saveTake({ title: 'voz', blob: new Blob([new Uint8Array([1, 2, 3])]), mime: 'audio/wav', durationSec: 2, source: 'studio' });
    const s0 = createSession('Demo');
    const saved = await studio.save(addClip(s0, s0.tracks[0].id, take, 0).session);
    expect((await studio.list()).map((x) => x.title)).toEqual(['Demo']);
    await expect(creative.deleteTake(take.id)).rejects.toThrow(/la usa la sesión del Estudio "Demo"/);
    const idea = await creative.saveIdea({ kind: 'sound', title: 'voz', notes: '', tags: [], takeId: take.id });
    await creative.deleteIdea(idea.id);
    expect(await creative.take(take.id)).toBeTruthy(); // the idea goes, the recording stays for the session
    await studio.setLatencyMs(12.5);
    expect(await studio.latencyMs()).toBe(12.5);

    const backup = await new ProjectRepository(db).exportBackup();
    expect(backup.version).toBe(4);
    expect(backup.sessions).toHaveLength(1);
    const db2 = new MusicLabDB(`studio-${Math.random()}`);
    await new ProjectRepository(db2).importBackup(JSON.parse(JSON.stringify(backup)));
    expect((await new StudioRepository(db2).get(saved.id))!.tracks[0].clips[0].takeId).toBe(take.id);
    expect(await new CreativeRepository(db2).take(take.id)).toBeTruthy();

    await studio.remove(saved.id);
    await creative.deleteTake(take.id);
    expect(await creative.take(take.id)).toBeUndefined();
  });
});
