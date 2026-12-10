/**
 * Studio sessions (Phase 6): audio clips on tracks, in seconds.
 *
 * A clip plays the region [offset, offset + length) of a source recording (a Take), starting at
 * `start` on the timeline, `loops` times in a row. Everything here is pure and immutable; the audio
 * engine only reads it.
 */
import { EditError } from '../domain/operations';
import { newId } from '../domain/score';

export interface Clip {
  id: string;
  takeId: string;
  name: string;
  /** Timeline position of the first pass, seconds */
  start: number;
  /** Where the region begins inside the source, seconds */
  offset: number;
  /** Length of one pass, seconds */
  length: number;
  /** Number of consecutive passes (1 = no loop) */
  loops: number;
  gainDb: number;
  /** Fade in at the start of the first pass and fade out at the end of the last, seconds */
  fadeIn: number;
  fadeOut: number;
}

export interface StudioTrack {
  id: string;
  name: string;
  volumeDb: number;
  /** −1 (left) … 1 (right) */
  pan: number;
  mute: boolean;
  solo: boolean;
  clips: Clip[];
}

export interface StudioSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  beatsPerBar: number;
  masterDb: number;
  tracks: StudioTrack[];
  /** Cycle region for playback and export, seconds */
  loop: { start: number; end: number } | null;
}

/** Shortest clip pass the editor allows, seconds */
export const MIN_CLIP = 0.05;
export const MAX_LOOPS = 64;
export const MIN_DB = -60;
export const MAX_DB = 12;

export function createSession(title = 'Sesión nueva', bpm = 90): StudioSession {
  const now = Date.now();
  return { id: newId('ses'), title, createdAt: now, updatedAt: now, bpm, beatsPerBar: 4, masterDb: 0, tracks: [newTrack('Pista 1')], loop: null };
}

export function newTrack(name: string): StudioTrack {
  return { id: newId('trk'), name, volumeDb: 0, pan: 0, mute: false, solo: false, clips: [] };
}

export const clipEnd = (c: Clip) => c.start + c.length * c.loops;
export const sessionEnd = (s: StudioSession) => Math.max(0, ...s.tracks.flatMap((t) => t.clips.map(clipEnd)));

export const beatSec = (s: Pick<StudioSession, 'bpm'>) => 60 / s.bpm;
export const barSec = (s: Pick<StudioSession, 'bpm' | 'beatsPerBar'>) => beatSec(s) * s.beatsPerBar;

/** Nearest grid line (in beats, e.g. 1 = beat, 0.5 = eighth) at or after 0 */
export function snap(t: number, s: Pick<StudioSession, 'bpm'>, division = 1): number {
  const g = beatSec(s) * division;
  return Math.max(0, Math.round(t / g) * g);
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

// ---------------------------------------------------------------- lookup

export function findClip(s: StudioSession, clipId: string): { track: StudioTrack; clip: Clip } {
  for (const track of s.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  throw new EditError('Ese clip ya no existe');
}

function track(s: StudioSession, id: string): StudioTrack {
  const t = s.tracks.find((x) => x.id === id);
  if (!t) throw new EditError('Esa pista ya no existe');
  return t;
}

function mapClip(s: StudioSession, clipId: string, f: (c: Clip) => Clip): StudioSession {
  findClip(s, clipId);
  return { ...s, tracks: s.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === clipId ? normalizeFades(f(c)) : c)) })) };
}

function mapTrack(s: StudioSession, id: string, f: (t: StudioTrack) => StudioTrack): StudioSession {
  track(s, id);
  return { ...s, tracks: s.tracks.map((t) => (t.id === id ? f(t) : t)) };
}

/** Fades never overlap: together they fit in the clip's total length. */
function normalizeFades(c: Clip): Clip {
  const total = c.length * c.loops;
  const fadeIn = clamp(c.fadeIn, 0, total);
  const fadeOut = clamp(c.fadeOut, 0, total - fadeIn);
  return fadeIn === c.fadeIn && fadeOut === c.fadeOut ? c : { ...c, fadeIn, fadeOut };
}

// ---------------------------------------------------------------- tracks

export function addTrack(s: StudioSession, name?: string): StudioSession {
  return { ...s, tracks: [...s.tracks, newTrack(name ?? `Pista ${s.tracks.length + 1}`)] };
}

export function removeTrack(s: StudioSession, id: string): StudioSession {
  track(s, id);
  if (s.tracks.length === 1) throw new EditError('Una sesión necesita al menos una pista');
  return { ...s, tracks: s.tracks.filter((t) => t.id !== id) };
}

export function setTrack(s: StudioSession, id: string, patch: Partial<Pick<StudioTrack, 'name' | 'volumeDb' | 'pan' | 'mute' | 'solo'>>): StudioSession {
  return mapTrack(s, id, (t) => ({
    ...t,
    ...patch,
    ...(patch.volumeDb !== undefined ? { volumeDb: clamp(patch.volumeDb, MIN_DB, MAX_DB) } : {}),
    ...(patch.pan !== undefined ? { pan: clamp(patch.pan, -1, 1) } : {}),
    ...(patch.name !== undefined ? { name: patch.name.trim() || t.name } : {}),
  }));
}

// ---------------------------------------------------------------- clips

export function addClip(s: StudioSession, trackId: string, source: { id: string; title: string; durationSec: number }, start: number): { session: StudioSession; clipId: string } {
  if (!(source.durationSec > MIN_CLIP)) throw new EditError(`"${source.title}" es demasiado corta o no tiene audio`);
  const clip: Clip = { id: newId('clip'), takeId: source.id, name: source.title, start: Math.max(0, r6(start)), offset: 0, length: source.durationSec, loops: 1, gainDb: 0, fadeIn: 0, fadeOut: 0 };
  return { session: mapTrack(s, trackId, (t) => ({ ...t, clips: [...t.clips, clip] })), clipId: clip.id };
}

/** Move a clip in time and, optionally, to another track. */
export function moveClip(s: StudioSession, clipId: string, start: number, toTrackId?: string): StudioSession {
  const { track: from, clip } = findClip(s, clipId);
  const moved = { ...clip, start: Math.max(0, r6(start)) };
  const dest = toTrackId ?? from.id;
  track(s, dest);
  return {
    ...s,
    tracks: s.tracks.map((t) => {
      const clips = t.clips.filter((c) => c.id !== clipId);
      return t.id === dest ? { ...t, clips: t.id === from.id ? t.clips.map((c) => (c.id === clipId ? moved : c)) : [...clips, moved] } : { ...t, clips };
    }),
  };
}

/**
 * Drag the left edge to `newStart`: the audio stays where it is on the timeline, only the visible
 * region changes. Bounded by the start of the source and the minimum clip length.
 */
export function trimStart(s: StudioSession, clipId: string, newStart: number): StudioSession {
  return mapClip(s, clipId, (c) => {
    // bounded by: the start of the source, the minimum length, and the start of the timeline
    const delta = Math.max(clamp(newStart - c.start, -c.offset, c.length - MIN_CLIP), -c.start);
    return { ...c, start: r6(c.start + delta), offset: r6(c.offset + delta), length: r6(c.length - delta) };
  });
}

/** Set the length of one pass; it cannot run past the end of the source. */
export function trimEnd(s: StudioSession, clipId: string, newLength: number, sourceDuration: number): StudioSession {
  return mapClip(s, clipId, (c) => ({ ...c, length: r6(clamp(newLength, MIN_CLIP, sourceDuration - c.offset)) }));
}

export function setLoops(s: StudioSession, clipId: string, loops: number): StudioSession {
  return mapClip(s, clipId, (c) => ({ ...c, loops: clamp(Math.round(loops), 1, MAX_LOOPS) }));
}

export function setClip(s: StudioSession, clipId: string, patch: Partial<Pick<Clip, 'name' | 'gainDb' | 'fadeIn' | 'fadeOut'>>): StudioSession {
  return mapClip(s, clipId, (c) => ({
    ...c,
    ...patch,
    ...(patch.gainDb !== undefined ? { gainDb: clamp(patch.gainDb, MIN_DB, MAX_DB) } : {}),
    ...(patch.fadeIn !== undefined ? { fadeIn: Math.max(0, patch.fadeIn) } : {}),
    ...(patch.fadeOut !== undefined ? { fadeOut: Math.max(0, patch.fadeOut) } : {}),
  }));
}

/** Cut a clip in two at timeline time `t`; the halves keep the same audio in the same place. */
export function splitClip(s: StudioSession, clipId: string, t: number): { session: StudioSession; rightId: string } {
  const { track: tr, clip: c } = findClip(s, clipId);
  if (c.loops > 1) throw new EditError('Para cortar un clip en loop, primero dejalo en una sola pasada');
  const at = t - c.start;
  if (at < MIN_CLIP || at > c.length - MIN_CLIP) throw new EditError('El cursor tiene que estar dentro del clip para cortarlo');
  const left: Clip = { ...c, length: r6(at), fadeOut: 0 };
  const right: Clip = { ...c, id: newId('clip'), start: r6(t), offset: r6(c.offset + at), length: r6(c.length - at), fadeIn: 0 };
  return {
    session: { ...s, tracks: s.tracks.map((x) => (x.id === tr.id ? { ...x, clips: x.clips.flatMap((y) => (y.id === clipId ? [normalizeFades(left), normalizeFades(right)] : [y])) } : x)) },
    rightId: right.id,
  };
}

/** Copy a clip right after itself on the same track (layering a phrase, repeating a section). */
export function duplicateClip(s: StudioSession, clipId: string): { session: StudioSession; clipId: string } {
  const { track: tr, clip: c } = findClip(s, clipId);
  const copy: Clip = { ...c, id: newId('clip'), start: r6(clipEnd(c)) };
  return { session: { ...s, tracks: s.tracks.map((x) => (x.id === tr.id ? { ...x, clips: [...x.clips, copy] } : x)) }, clipId: copy.id };
}

export function deleteClip(s: StudioSession, clipId: string): StudioSession {
  findClip(s, clipId);
  return { ...s, tracks: s.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) })) };
}

export function setLoopRegion(s: StudioSession, region: { start: number; end: number } | null): StudioSession {
  if (!region) return { ...s, loop: null };
  const start = Math.max(0, Math.min(region.start, region.end));
  const end = Math.max(region.start, region.end);
  if (end - start < MIN_CLIP) throw new EditError('La región de loop es demasiado corta');
  return { ...s, loop: { start: r6(start), end: r6(end) } };
}

export function setTempo(s: StudioSession, bpm: number, beatsPerBar = s.beatsPerBar): StudioSession {
  return { ...s, bpm: clamp(Math.round(bpm), 30, 300), beatsPerBar: clamp(Math.round(beatsPerBar), 1, 12) };
}

// ---------------------------------------------------------------- checks

export interface SessionIssue { level: 'error' | 'warning'; message: string; clipId?: string }

/** Problems a person should see: missing recordings, regions past the end of their source. */
export function validateSession(s: StudioSession, sources: Map<string, { durationSec: number }>): SessionIssue[] {
  const out: SessionIssue[] = [];
  for (const t of s.tracks)
    for (const c of t.clips) {
      const src = sources.get(c.takeId);
      if (!src) out.push({ level: 'error', message: `${t.name}: el audio de "${c.name}" ya no está en este navegador`, clipId: c.id });
      else if (c.offset + c.length > src.durationSec + 0.01) out.push({ level: 'warning', message: `${t.name}: "${c.name}" pide más audio del que tiene la grabación; el final suena en silencio`, clipId: c.id });
    }
  return out;
}
