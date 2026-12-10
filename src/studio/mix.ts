/**
 * What the studio plays, as plain data: one event per clip pass, with its gain envelope. Real-time
 * playback and the offline WAV render schedule exactly the same events, so the export sounds like
 * what you heard.
 */
import { MIN_DB, StudioSession } from './session';

/** Gain breakpoints [seconds from event start, multiplier 0…1], linear between points */
export type Envelope = [number, number][];

export interface PlayEvent {
  trackId: string;
  clipId: string;
  takeId: string;
  /** Timeline time, seconds */
  when: number;
  /** Position inside the source, seconds */
  offset: number;
  duration: number;
  /** Clip gain, linear */
  gain: number;
  env: Envelope;
}

export const dbToGain = (db: number) => (db <= MIN_DB ? 0 : 10 ** (db / 20));
export const gainToDb = (g: number) => (g <= 0 ? -Infinity : 20 * Math.log10(g));

/**
 * Web Audio's StereoPannerNode algorithm for a stereo input (the track bus is always stereo; mono
 * clips are up-mixed to L = R first). Centre passes both sides unchanged; panning left fades the
 * right side and folds it into the left, and vice versa. Returns [LL, RL, RR, LR]:
 * outL = inL·LL + inR·RL, outR = inR·RR + inL·LR.
 */
export function stereoPan(pan: number): [number, number, number, number] {
  const p = Math.max(-1, Math.min(1, pan));
  if (p <= 0) {
    const x = ((p + 1) * Math.PI) / 2;
    return [1, Math.cos(x), Math.sin(x), 0];
  }
  const x = (p * Math.PI) / 2;
  return [Math.cos(x), 0, 1, Math.sin(x)];
}

/** Track gain after mute and solo: if any track is soloed, only soloed tracks sound. */
export function trackGains(s: StudioSession): Map<string, { gain: number; pan: number }> {
  const anySolo = s.tracks.some((t) => t.solo);
  return new Map(s.tracks.map((t) => [t.id, { gain: t.mute || (anySolo && !t.solo) ? 0 : dbToGain(t.volumeDb), pan: t.pan }]));
}

const EPS = 1e-9;

/** Fade envelope over a clip's whole span [0, total] */
export function fadeEnvelope(total: number, fadeIn: number, fadeOut: number): Envelope {
  const pts: Envelope = [[0, fadeIn > 0 ? 0 : 1]];
  if (fadeIn > 0) pts.push([fadeIn, 1]);
  if (fadeOut > 0 && total - fadeOut > pts[pts.length - 1][0] + EPS) pts.push([total - fadeOut, 1]);
  pts.push([total, fadeOut > 0 ? 0 : 1]);
  return dedupe(pts);
}

/** Value of an envelope at time t (held flat outside its points) */
export function envAt(env: Envelope, t: number): number {
  if (!env.length) return 1;
  if (t <= env[0][0]) return env[0][1];
  for (let i = 1; i < env.length; i++) {
    const [t1, v1] = env[i];
    if (t <= t1) {
      const [t0, v0] = env[i - 1];
      return t1 - t0 < EPS ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return env[env.length - 1][1];
}

/** The part of an envelope between a and b, re-based so that a → 0 */
export function sliceEnv(env: Envelope, a: number, b: number): Envelope {
  const inside = env.filter(([t]) => t > a + EPS && t < b - EPS).map(([t, v]): [number, number] => [t - a, v]);
  return dedupe([[0, envAt(env, a)], ...inside, [b - a, envAt(env, b)]]);
}

function dedupe(env: Envelope): Envelope {
  return env.filter((p, i) => i === 0 || Math.abs(p[0] - env[i - 1][0]) > EPS || Math.abs(p[1] - env[i - 1][1]) > EPS);
}

/** Every clip pass in the session, in timeline order. */
export function planSession(s: StudioSession): PlayEvent[] {
  const out: PlayEvent[] = [];
  for (const t of s.tracks)
    for (const c of t.clips) {
      const total = c.length * c.loops;
      const env = fadeEnvelope(total, c.fadeIn, c.fadeOut);
      for (let i = 0; i < c.loops; i++)
        out.push({ trackId: t.id, clipId: c.id, takeId: c.takeId, when: c.start + i * c.length, offset: c.offset, duration: c.length, gain: dbToGain(c.gainDb), env: sliceEnv(env, i * c.length, (i + 1) * c.length) });
    }
  return out.sort((a, b) => a.when - b.when);
}

/** Events cut to the window [from, to): used to start playback mid-clip and for loop cycles and region exports. */
export function windowPlan(events: PlayEvent[], from: number, to = Infinity): PlayEvent[] {
  const out: PlayEvent[] = [];
  for (const e of events) {
    const s = Math.max(e.when, from);
    const end = Math.min(e.when + e.duration, to);
    if (end - s <= EPS) continue;
    out.push({ ...e, when: s, offset: e.offset + (s - e.when), duration: end - s, env: sliceEnv(e.env, s - e.when, end - e.when) });
  }
  return out;
}

/** Decoded audio at the render's sample rate (decodeAudioData already resamples to the context rate) */
export interface SourceAudio { sampleRate: number; channels: Float32Array[] }

export interface RenderOptions {
  from: number;
  to: number;
  sampleRate: number;
  /** Only these tracks (stems). Mute and solo still apply unless `ignoreMuteSolo` */
  trackIds?: string[];
  ignoreMuteSolo?: boolean;
  /** Apply the master fader (mixdown yes, stems no) */
  master?: boolean;
}

/**
 * Offline stereo mix of [from, to): the same events, envelopes, gains and pan law as playback.
 * Sources with another sample rate are refused rather than silently resampled.
 */
export function renderMix(s: StudioSession, sources: Map<string, SourceAudio>, o: RenderOptions): [Float32Array, Float32Array] {
  const frames = Math.max(0, Math.round((o.to - o.from) * o.sampleRate));
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  const gains = trackGains(s);
  const master = o.master ? dbToGain(s.masterDb) : 1;
  const only = o.trackIds ? new Set(o.trackIds) : null;
  const byTrack = new Map<string, PlayEvent[]>();
  for (const e of windowPlan(planSession(s), o.from, o.to)) {
    if (only && !only.has(e.trackId)) continue;
    byTrack.set(e.trackId, [...(byTrack.get(e.trackId) ?? []), e]);
  }
  const busL = new Float32Array(frames);
  const busR = new Float32Array(frames);
  for (const t of s.tracks) {
    const events = byTrack.get(t.id);
    if (!events) continue;
    const tg = o.ignoreMuteSolo ? { gain: dbToGain(t.volumeDb), pan: t.pan } : gains.get(t.id)!;
    if (tg.gain === 0) continue;
    busL.fill(0);
    busR.fill(0);
    for (const e of events) {
      const src = sources.get(e.takeId);
      if (!src) continue;
      if (src.sampleRate !== o.sampleRate) throw new Error(`"${e.takeId}" está a ${src.sampleRate} Hz y la mezcla a ${o.sampleRate} Hz`);
      const cl = src.channels[0];
      const cr = src.channels[1] ?? cl; // mono → both sides
      const start = Math.round((e.when - o.from) * o.sampleRate);
      const n = Math.round(e.duration * o.sampleRate);
      const srcStart = Math.round(e.offset * o.sampleRate);
      let k = 1;
      for (let i = 0; i < n; i++) {
        const out = start + i;
        const si = srcStart + i;
        if (out < 0 || out >= frames) continue;
        if (si >= cl.length) break;
        const t = i / o.sampleRate;
        while (k < e.env.length - 1 && e.env[k][0] < t) k++;
        const g = e.gain * envSeg(e.env, k, t);
        busL[out] += cl[si] * g;
        busR[out] += cr[si] * g;
      }
    }
    const [ll, rl, rr, lr] = stereoPan(tg.pan);
    const g = tg.gain * master;
    for (let i = 0; i < frames; i++) {
      const l = busL[i];
      const r = busR[i];
      L[i] += (l * ll + r * rl) * g;
      R[i] += (r * rr + l * lr) * g;
    }
  }
  return [L, R];
}

/** Envelope value at t, given that t falls in the segment ending at point k (k advances monotonically) */
function envSeg(env: Envelope, k: number, t: number): number {
  if (env.length < 2) return env[0]?.[1] ?? 1;
  const [t0, v0] = env[k - 1];
  const [t1, v1] = env[k];
  if (t <= t0) return v0;
  if (t >= t1) return v1;
  return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
}

/** Waveform overview: the peak absolute value in each bucket of `size` samples. */
export function computePeaks(data: Float32Array, size: number): Float32Array {
  const n = Math.ceil(data.length / size);
  const out = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    let m = 0;
    const end = Math.min(data.length, (b + 1) * size);
    for (let i = b * size; i < end; i++) {
      const v = Math.abs(data[i]);
      if (v > m) m = v;
    }
    out[b] = m;
  }
  return out;
}
