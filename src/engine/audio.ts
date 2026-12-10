/**
 * Playback engine: schedules the shared timeline (domain/timeline.ts) on Tone.js.
 * Timbres are synthesized approximations (TD-006), not sampled instruments.
 */
import * as Tone from 'tone';
import { PlaybackPatch, getInstrument } from '../domain/instruments';
import { measureTicks } from '../domain/duration';
import { Part, Score } from '../domain/score';
import { buildTimeline, playbackStartOf, ticksToSeconds } from '../domain/timeline';
import type { Cue } from '../learning/drills';

type Voice = { synth: Tone.PolySynth; out: Tone.Volume; pan: Tone.Panner };

export function makeVoice(patch: PlaybackPatch): Voice {
  const out = new Tone.Volume(0);
  const pan = new Tone.Panner(0);
  let synth: Tone.PolySynth;
  switch (patch) {
    case 'bowed': {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'fatsawtooth', count: 3, spread: 14 },
        envelope: { attack: 0.07, decay: 0.15, sustain: 0.85, release: 0.35 },
      });
      const filter = new Tone.Filter(2600, 'lowpass');
      const vib = new Tone.Vibrato(5.5, 0.06);
      synth.chain(vib, filter, out);
      break;
    }
    case 'plucked': {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.003, decay: 1.4, sustain: 0.0, release: 0.8 },
      });
      synth.chain(new Tone.Filter(3200, 'lowpass'), out);
      break;
    }
    case 'bass': {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'square4' },
        envelope: { attack: 0.006, decay: 0.5, sustain: 0.45, release: 0.25 },
      });
      synth.chain(new Tone.Filter(900, 'lowpass'), out);
      break;
    }
    case 'reed': {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'pulse', width: 0.3 } as Tone.OmniOscillatorOptions,
        envelope: { attack: 0.03, decay: 0.05, sustain: 0.9, release: 0.12 },
      });
      synth.chain(new Tone.Filter(3000, 'lowpass'), out);
      break;
    }
    case 'keys': {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'fmtriangle', modulationIndex: 1.2, harmonicity: 2 } as Tone.OmniOscillatorOptions,
        envelope: { attack: 0.004, decay: 1.1, sustain: 0.25, release: 0.9 },
      });
      synth.chain(new Tone.Filter(2800, 'lowpass'), out);
      break;
    }
    case 'drive': {
      // Overdriven guitar: bright saw through distortion and a cabinet-like low-pass
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'fatsawtooth', count: 2, spread: 10 },
        envelope: { attack: 0.004, decay: 0.3, sustain: 0.6, release: 0.15 },
      });
      synth.chain(new Tone.Distortion(0.55), new Tone.Filter(2400, 'lowpass'), out);
      break;
    }
  }
  synth.maxPolyphony = 16;
  synth.volume.value = -10;
  out.connect(pan);
  pan.toDestination();
  return { synth, out, pan };
}

function audible(parts: Part[], p: Part): boolean {
  const anySolo = parts.some((x) => x.solo);
  return anySolo ? p.solo : !p.muted;
}

const gainDb = (v: number) => (v <= 0.001 ? -Infinity : 20 * Math.log10(v));

export class AudioEngine {
  private voices = new Map<string, Voice>();
  private patchOf = new Map<string, PlaybackPatch>();
  private preview: Map<PlaybackPatch, Voice> = new Map();
  playing = false;

  private voiceFor(p: Part): Voice {
    const patch = getInstrument(p.instrumentId).patch;
    let v = this.voices.get(p.id);
    if (!v || this.patchOf.get(p.id) !== patch) {
      v?.synth.dispose();
      v = makeVoice(patch);
      this.voices.set(p.id, v);
      this.patchOf.set(p.id, patch);
    }
    return v;
  }

  /** Apply mixer state (volume, pan, mute, solo) — also while playing. */
  applyMix(score: Score) {
    for (const p of score.parts) {
      const v = this.voiceFor(p);
      v.out.volume.rampTo(audible(score.parts, p) ? gainDb(p.volume) : -Infinity, 0.05);
      v.pan.pan.rampTo(p.pan, 0.05);
    }
  }

  async play(score: Score, fromMeasure: number, onEvent: (eventIds: string[]) => void, onEnd: () => void) {
    await Tone.start();
    this.stop();
    const transport = Tone.getTransport();
    transport.cancel();
    transport.loop = false; // the backing player loops; score playback never does
    transport.position = 0;
    this.applyMix(score);
    const tl = buildTimeline(score);
    // With repeats, a written measure's first playback position can differ from its index.
    const offset = playbackStartOf(tl, fromMeasure, measureTicks(score.timeSig));
    const sec = (t: number) => ticksToSeconds(t - offset, score.tempoBpm);
    const lead = 0.05;
    for (const n of tl.notes) {
      if (n.startTick < offset) continue;
      const part = score.parts.find((p) => p.id === n.partId)!;
      const v = this.voiceFor(part);
      const freq = Tone.Frequency(n.midi, 'midi').toFrequency();
      const d = Math.max(0.03, ticksToSeconds(n.durationTicks, score.tempoBpm) * 0.96);
      transport.schedule((time) => v.synth.triggerAttackRelease(freq, d, time, n.velocity), sec(n.startTick) + lead);
    }
    // Highlight groups of simultaneous events
    const byTick = new Map<number, string[]>();
    for (const e of tl.events) if (e.startTick >= offset) byTick.set(e.startTick, [...(byTick.get(e.startTick) ?? []), e.eventId]);
    for (const [t, ids] of byTick) transport.schedule((time) => Tone.getDraw().schedule(() => onEvent(ids), time), sec(t) + lead);
    transport.schedule((time) => Tone.getDraw().schedule(() => { this.stop(); onEnd(); }, time), sec(tl.totalTicks) + lead + 0.2);
    this.playing = true;
    transport.start('+0.02');
  }

  stop() {
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    for (const v of this.voices.values()) v.synth.releaseAll();
    this.playing = false;
  }

  /** Short audition of a pitch while entering notes. */
  async audition(instrumentId: string, midis: number[]) {
    await Tone.start();
    const patch = getInstrument(instrumentId).patch;
    let v = this.preview.get(patch);
    if (!v) {
      v = makeVoice(patch);
      this.preview.set(patch, v);
    }
    v.synth.triggerAttackRelease(midis.map((m) => Tone.Frequency(m, 'midi').toFrequency()), 0.35, undefined, 0.6);
  }
}

export const audioEngine = new AudioEngine();

/** Plays drill cues (absolute times in seconds). A new voice per run, so stop() cancels everything scheduled. */
export class CuePlayer {
  private voice: Voice | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  async play(cues: Cue[], patch: PlaybackPatch = 'keys', onEnd?: () => void): Promise<number> {
    await Tone.start();
    this.stop();
    const v = makeVoice(patch);
    v.synth.volume.value = -6;
    this.voice = v;
    const t0 = Tone.now() + 0.05;
    for (const c of cues) v.synth.triggerAttackRelease(c.midis.map((m) => Tone.Frequency(m, 'midi').toFrequency()), c.dur, t0 + c.start, 0.75);
    const total = Math.max(0, ...cues.map((c) => c.start + c.dur));
    this.timer = setTimeout(() => {
      this.timer = null;
      onEnd?.();
    }, (total + 0.1) * 1000);
    return total;
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.voice) {
      const v = this.voice;
      this.voice = null;
      v.synth.releaseAll();
      setTimeout(() => {
        v.synth.dispose();
        v.out.dispose();
        v.pan.dispose();
      }, 1200);
    }
  }
}

export const cuePlayer = new CuePlayer();
