/**
 * Studio audio engine (Phase 6): its own Web Audio context, decoding, real-time playback of the
 * session plan (studio/mix.ts), the metronome, microphone capture and latency calibration.
 *
 * Graph: source → clip gain (fades) → track bus (always stereo) → StereoPanner → master → out.
 * The offline export (renderMix) implements the same graph in TypeScript.
 */
import { estimateLatency, LatencyResult } from '../studio/latency';
import { PlayEvent, SourceAudio, computePeaks, dbToGain, planSession, trackGains, windowPlan } from '../studio/mix';
import { StudioSession, barSec, beatSec } from '../studio/session';

/** Waveform resolution: peak values per second */
export const PEAKS_PER_SEC = 200;

const CAPTURE_WORKLET = `
class MmlCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = true;
    this.buf = new Float32Array(8192);
    this.n = 0;
    this.first = -1;
    this.port.onmessage = (e) => { if (e.data === 'stop') { this.flush(); this.on = false; this.port.postMessage({ done: true }); } };
  }
  flush() {
    if (this.n) this.port.postMessage({ frame: this.first, data: this.buf.slice(0, this.n) });
    this.n = 0;
    this.first = -1;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (this.on && ch) {
      if (this.first < 0) this.first = currentFrame;
      if (this.n + ch.length > this.buf.length) { this.flush(); this.first = currentFrame; }
      this.buf.set(ch, this.n);
      this.n += ch.length;
    }
    return this.on;
  }
}
registerProcessor('mml-capture', MmlCapture);
`;

interface Running {
  t0: number;
  from: number;
  cycle: { start: number; end: number } | null;
  nodes: AudioScheduledSourceNode[];
  timer: number;
  end: number;
}

export class StudioEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private peakCache = new Map<string, Float32Array>();
  private master: GainNode | null = null;
  private buses = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
  private run: Running | null = null;
  private capture: { stream: MediaStream; node: AudioWorkletNode; src: MediaStreamAudioSourceNode; chunks: { frame: number; data: Float32Array }[]; done: Promise<void> } | null = null;
  private workletReady: Promise<void> | null = null;
  onEnd: (() => void) | null = null;

  /** The context, created on first use; decoding works even while the browser keeps it suspended */
  private ensure(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** The context, running (call from a click or key press: browsers only start audio after a gesture) */
  async context(): Promise<AudioContext> {
    const ctx = this.ensure();
    if (ctx.state !== 'running') await ctx.resume();
    return ctx;
  }

  get sampleRate(): number | null {
    return this.ctx?.sampleRate ?? null;
  }

  has(takeId: string) {
    return this.buffers.has(takeId);
  }

  /** Decode a recording (cached). Phone formats depend on the browser: m4a/AAC, mp3, wav, ogg/opus, webm. */
  async load(takeId: string, blob: Blob): Promise<AudioBuffer> {
    const hit = this.buffers.get(takeId);
    if (hit) return hit;
    const buf = await this.decode(blob);
    this.buffers.set(takeId, buf);
    return buf;
  }

  /** Decode without caching (to check an import before saving it) */
  async decode(blob: Blob): Promise<AudioBuffer> {
    const ctx = this.ensure();
    try {
      return await ctx.decodeAudioData(await blob.arrayBuffer());
    } catch {
      throw new Error('Este navegador no puede leer ese formato de audio. Probá con m4a, mp3, wav u ogg (los .amr y .3gp de algunos celulares hay que convertirlos).');
    }
  }

  /** Keep a freshly recorded buffer without re-decoding it */
  adopt(takeId: string, buf: AudioBuffer) {
    this.buffers.set(takeId, buf);
  }

  peaks(takeId: string): Float32Array | null {
    const cached = this.peakCache.get(takeId);
    if (cached) return cached;
    const b = this.buffers.get(takeId);
    if (!b) return null;
    const size = Math.max(1, Math.round(b.sampleRate / PEAKS_PER_SEC));
    const per = Array.from({ length: b.numberOfChannels }, (_, c) => computePeaks(b.getChannelData(c), size));
    const p = per.reduce((acc, x) => acc.map((v, i) => Math.max(v, x[i])));
    this.peakCache.set(takeId, p);
    return p;
  }

  sources(): Map<string, SourceAudio> {
    return new Map([...this.buffers].map(([id, b]) => [id, { sampleRate: b.sampleRate, channels: Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c)) }]));
  }

  // ---------------------------------------------------------------- playback

  /** Apply volume, pan, mute, solo and master to what is playing, without restarting it */
  updateMix(s: StudioSession) {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(dbToGain(s.masterDb), now, 0.01);
    for (const [id, g] of trackGains(s)) {
      const bus = this.buses.get(id);
      if (!bus) continue;
      bus.gain.gain.setTargetAtTime(g.gain, now, 0.01);
      bus.pan.pan.setTargetAtTime(g.pan, now, 0.01);
    }
  }

  private bus(ctx: AudioContext, id: string) {
    let b = this.buses.get(id);
    if (!b) {
      const gain = ctx.createGain();
      // always stereo, so mono clips are up-mixed to L = R before panning (as in renderMix)
      gain.channelCount = 2;
      gain.channelCountMode = 'explicit';
      gain.channelInterpretation = 'speakers';
      const pan = ctx.createStereoPanner();
      gain.connect(pan).connect(this.master!);
      b = { gain, pan };
      this.buses.set(id, b);
    }
    return b;
  }

  private schedule(ctx: AudioContext, events: PlayEvent[], from: number, at: number, nodes: AudioScheduledSourceNode[]) {
    for (const e of events) {
      const buf = this.buffers.get(e.takeId);
      if (!buf) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      const t = at + (e.when - from);
      const start = Math.max(t, ctx.currentTime);
      const late = start - t; // when scheduling slightly in the past, skip that much audio
      g.gain.setValueAtTime(e.gain * e.env[0][1], t);
      for (const [et, v] of e.env.slice(1)) g.gain.linearRampToValueAtTime(e.gain * v, t + et);
      src.connect(g).connect(this.bus(ctx, e.trackId).gain);
      if (e.duration - late > 0.001) src.start(start, e.offset + late, e.duration - late);
      nodes.push(src);
    }
  }

  private clicks(ctx: AudioContext, s: StudioSession, from: number, to: number, at: number, nodes: AudioScheduledSourceNode[]) {
    const beat = beatSec(s);
    for (let k = Math.ceil(from / beat - 1e-9); k * beat < to - 1e-9; k++) this.click(ctx, at + (k * beat - from), k % s.beatsPerBar === 0, nodes);
  }

  private click(ctx: AudioContext, t: number, accent: boolean, nodes: AudioScheduledSourceNode[], level = 0.35) {
    if (t < ctx.currentTime) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = accent ? 1760 : 1320;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.05);
    nodes.push(o);
  }

  /**
   * Play from timeline time `from`. With a loop region (cycle) playback wraps from its end to its
   * start. `countInBars` clicks a bar (or more) before the timeline starts. Returns the context time
   * at which `from` is heard.
   */
  async play(s: StudioSession, from: number, o: { cycle: boolean; metronome: boolean; countInBars?: number }): Promise<number> {
    this.stop();
    const ctx = await this.context();
    this.updateMixInit(ctx, s);
    const cycle = o.cycle && s.loop ? s.loop : null;
    if (cycle && (from < cycle.start || from >= cycle.end)) from = cycle.start;
    const countIn = (o.countInBars ?? 0) * barSec(s);
    const t0 = ctx.currentTime + 0.12 + countIn;
    const nodes: AudioScheduledSourceNode[] = [];
    if (countIn) for (let k = 0; k * beatSec(s) < countIn - 1e-9; k++) this.click(ctx, t0 - countIn + k * beatSec(s), k % s.beatsPerBar === 0, nodes);
    const plan = planSession(s);
    const end = Math.max(...plan.map((e) => e.when + e.duration), from);
    const run: Running = { t0, from, cycle, nodes, timer: 0, end };
    if (!cycle) {
      this.schedule(ctx, windowPlan(plan, from), from, t0, nodes);
      if (o.metronome) this.clicks(ctx, s, from, Math.max(end, from + barSec(s) * 64), t0, nodes);
    } else {
      // first pass from `from` to the end of the region, then whole passes, scheduled a second ahead
      let passFrom = from;
      let passAt = t0;
      const pump = () => {
        while (passAt - ctx.currentTime < 1) {
          this.schedule(ctx, windowPlan(plan, passFrom, cycle.end), passFrom, passAt, nodes);
          if (o.metronome) this.clicks(ctx, s, passFrom, cycle.end, passAt, nodes);
          passAt += cycle.end - passFrom;
          passFrom = cycle.start;
        }
        // forget nodes that have finished
        if (nodes.length > 400) nodes.splice(0, nodes.length - 400);
      };
      pump();
      run.timer = window.setInterval(pump, 200);
    }
    if (!cycle && !o.metronome) {
      run.timer = window.setInterval(() => {
        if (this.capture) return; // recording keeps going past the last clip
        if (ctx.currentTime > t0 + (end - from) + 0.05) {
          this.stop();
          this.onEnd?.();
        }
      }, 100);
    }
    this.run = run;
    return t0;
  }

  private updateMixInit(ctx: AudioContext, s: StudioSession) {
    for (const t of s.tracks) this.bus(ctx, t.id);
    this.updateMix(s);
  }

  /** Current timeline position, or null when stopped (negative during a count-in) */
  position(): number | null {
    const r = this.run;
    if (!r || !this.ctx) return null;
    const el = this.ctx.currentTime - r.t0;
    if (!r.cycle || el < 0) return r.from + el;
    const first = r.cycle.end - r.from;
    if (el < first) return r.from + el;
    return r.cycle.start + ((el - first) % (r.cycle.end - r.cycle.start));
  }

  get playing() {
    return this.run !== null;
  }

  stop() {
    const r = this.run;
    if (!r) return;
    clearInterval(r.timer);
    for (const n of r.nodes) {
      try {
        n.stop();
      } catch {
        /* not started yet or already stopped */
      }
    }
    this.run = null;
  }

  // ---------------------------------------------------------------- capture

  private async worklet(ctx: AudioContext) {
    this.workletReady ??= ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'text/javascript' })));
    await this.workletReady;
  }

  /** Open the microphone and start capturing. Raw input: no echo cancellation, noise suppression or AGC. */
  async startCapture(): Promise<void> {
    if (this.capture) throw new Error('Ya se está grabando');
    const ctx = await this.context();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no da acceso al micrófono.');
    await this.worklet(ctx);
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'mml-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const chunks: { frame: number; data: Float32Array }[] = [];
    let finish!: () => void;
    const done = new Promise<void>((r) => (finish = r));
    node.port.onmessage = (e) => (e.data.done ? finish() : chunks.push(e.data));
    const sink = ctx.createGain();
    sink.gain.value = 0; // keeps the worklet pulled without monitoring the mic (no feedback)
    src.connect(node).connect(sink).connect(ctx.destination);
    this.capture = { stream, node, src, chunks, done };
  }

  /** Stop capturing: mono samples and the context time of the first one. */
  async stopCapture(): Promise<{ data: Float32Array; startTime: number; sampleRate: number }> {
    const c = this.capture;
    if (!c || !this.ctx) throw new Error('No se está grabando');
    c.node.port.postMessage('stop');
    await Promise.race([c.done, new Promise((r) => setTimeout(r, 1000))]);
    c.stream.getTracks().forEach((t) => t.stop());
    c.src.disconnect();
    c.node.disconnect();
    this.capture = null;
    if (!c.chunks.length) throw new Error('El micrófono no entregó audio');
    const first = c.chunks[0].frame;
    const last = c.chunks[c.chunks.length - 1];
    const data = new Float32Array(last.frame - first + last.data.length);
    for (const ch of c.chunks) data.set(ch.data, ch.frame - first); // gaps (if any) stay silent
    return { data, startTime: first / this.ctx.sampleRate, sampleRate: this.ctx.sampleRate };
  }

  get capturing() {
    return this.capture !== null;
  }

  /** Play 8 clicks through the speakers, record them, and measure the round trip. */
  async calibrate(): Promise<LatencyResult> {
    this.stop();
    const ctx = await this.context();
    await this.startCapture();
    const nodes: AudioScheduledSourceNode[] = [];
    // let the capture start, then click at known context times
    await new Promise((r) => setTimeout(r, 300));
    const base = ctx.currentTime + 0.5;
    const rel = Array.from({ length: 8 }, (_, i) => i * 0.5); // seconds after `base`
    for (const t of rel) this.click(ctx, base + t, true, nodes, 0.9);
    await new Promise((r) => setTimeout(r, (0.5 + rel[rel.length - 1] + 0.8) * 1000));
    const rec = await this.stopCapture();
    const frames = rel.map((t) => Math.round((base + t - rec.startTime) * rec.sampleRate));
    return estimateLatency(rec.data, rec.sampleRate, frames);
  }

  /** Mono samples → AudioBuffer at the context rate */
  async toBuffer(data: Float32Array, sampleRate: number): Promise<AudioBuffer> {
    const ctx = this.ensure();
    const b = ctx.createBuffer(1, Math.max(1, data.length), sampleRate);
    b.copyToChannel(new Float32Array(data), 0);
    return b;
  }
}
