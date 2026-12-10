/**
 * Plays a BackingTrack (improv/styles.ts) as a loop on the Tone.js transport, with a one-bar count-in,
 * live tempo and per-part volume/mute. Drums are synthesized (TD-006): recognisable, not realistic.
 * Also: TakeRecorder, which records the microphone locally (MediaRecorder) while the band plays.
 */
import * as Tone from 'tone';
import { PPQ } from '../domain/duration';
import { BackingPart, BackingTrack, Drum, STYLES, TICKS_PER_BAR } from '../improv/styles';
import { makeVoice } from './audio';

class DrumKit {
  readonly out = new Tone.Volume(-4).toDestination();
  private kick = new Tone.MembraneSynth({ pitchDecay: 0.04, octaves: 6, envelope: { attack: 0.001, decay: 0.35, sustain: 0 } }).connect(this.out);
  private snare = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.16, sustain: 0 } }).connect(new Tone.Filter(1800, 'highpass').connect(this.out));
  private snareBody = new Tone.MembraneSynth({ pitchDecay: 0.01, octaves: 2, envelope: { attack: 0.001, decay: 0.09, sustain: 0 } }).connect(this.out);
  private hat = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.045, sustain: 0 } }).connect(new Tone.Filter(7500, 'highpass').connect(this.out));
  private hatOpen = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.28, sustain: 0 } }).connect(new Tone.Filter(6500, 'highpass').connect(this.out));
  private ride = new Tone.MetalSynth({ envelope: { attack: 0.001, decay: 0.9, release: 0.3 }, harmonicity: 5.1, modulationIndex: 20, resonance: 5000, octaves: 1.2 }).connect(this.out);
  private crash = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.002, decay: 1.4, sustain: 0 } }).connect(new Tone.Filter(4000, 'highpass').connect(this.out));
  private click = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.01 } }).connect(this.out);
  private wood = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.07, sustain: 0, release: 0.01 } }).connect(this.out);
  private conga = new Tone.MembraneSynth({ pitchDecay: 0.02, octaves: 1.5, envelope: { attack: 0.001, decay: 0.25, sustain: 0 } }).connect(this.out);
  private guiro = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.004, decay: 0.07, sustain: 0 } }).connect(new Tone.Filter(3200, 'bandpass').connect(this.out));
  private bell = new Tone.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.02 } }).connect(new Tone.Filter(2500, 'bandpass').connect(this.out));

  constructor() {
    this.ride.volume.value = -18;
    this.crash.volume.value = -10;
    this.hat.volume.value = -8;
    this.hatOpen.volume.value = -12;
    this.guiro.volume.value = -6;
    this.bell.volume.value = -14;
    this.wood.volume.value = -6;
  }

  hit(d: Drum, time: number, v: number) {
    switch (d) {
      case 'kick': return this.kick.triggerAttackRelease('C1', 0.3, time, v);
      case 'snare': this.snareBody.triggerAttackRelease('G2', 0.08, time, v * 0.6); return this.snare.triggerAttackRelease(0.15, time, v);
      case 'rim': return this.wood.triggerAttackRelease(1700, 0.03, time, v);
      case 'hat': return this.hat.triggerAttackRelease(0.04, time, v);
      case 'hat-foot': return this.hat.triggerAttackRelease(0.03, time, v * 0.7);
      case 'hat-open': return this.hatOpen.triggerAttackRelease(0.2, time, v);
      case 'ride': return this.ride.triggerAttackRelease(320, 0.6, time, v);
      case 'crash': return this.crash.triggerAttackRelease(1.2, time, v);
      case 'clave': return this.wood.triggerAttackRelease(2500, 0.05, time, v);
      case 'conga-hi': return this.conga.triggerAttackRelease('D3', 0.2, time, v);
      case 'conga-lo': return this.conga.triggerAttackRelease('A2', 0.2, time, v);
      case 'guiro': return this.guiro.triggerAttackRelease(0.06, time, v);
      case 'cowbell': return this.bell.triggerAttackRelease(800, 0.1, time, v);
      case 'click': return this.click.triggerAttackRelease(1500, 0.04, time, v);
    }
  }

  dispose() {
    for (const n of [this.kick, this.snare, this.snareBody, this.hat, this.hatOpen, this.ride, this.crash, this.click, this.wood, this.conga, this.guiro, this.bell, this.out]) n.dispose();
  }
}

export interface Mix {
  drums: number;
  bass: number;
  comp: number;
}

export interface Position {
  /** -1 during the count-in */
  bar: number;
  beat: number;
  chord: number;
}

export class BackingPlayer {
  private kit: DrumKit | null = null;
  private bass: ReturnType<typeof makeVoice> | null = null;
  private comp: ReturnType<typeof makeVoice> | null = null;
  private compPatch = '';
  private mix: Mix = { drums: 0.8, bass: 0.8, comp: 0.7 };
  playing = false;
  /** Audio-context time of the loop's first downbeat (after the count-in) */
  loopStartTime = 0;
  loopSeconds = 0;

  private ensure(track: BackingTrack) {
    if (!this.kit) this.kit = new DrumKit();
    if (!this.bass) this.bass = makeVoice('bass');
    const patch = STYLES[track.style].compPatch;
    if (!this.comp || this.compPatch !== patch) {
      this.comp?.synth.dispose();
      this.comp = makeVoice(patch);
      this.compPatch = patch;
    }
    this.applyMix(this.mix);
  }

  applyMix(m: Mix) {
    this.mix = m;
    const db = (v: number) => (v <= 0.001 ? -Infinity : 20 * Math.log10(v));
    this.kit?.out.volume.rampTo(db(m.drums) - 4, 0.05);
    this.bass?.out.volume.rampTo(db(m.bass), 0.05);
    this.comp?.out.volume.rampTo(db(m.comp), 0.05);
  }

  setTempo(bpm: number) {
    Tone.getTransport().bpm.rampTo(bpm, 0.1);
    this.loopSeconds = 0; // unknown until the next start; only used for take alignment at the start tempo
  }

  /**
   * Start the loop. `onPosition` is called on every beat (Draw-synchronized).
   * `countIn`: one bar of clicks before the band starts. Returns the audio-context time of the first downbeat.
   */
  async play(track: BackingTrack, bpm: number, onPosition: (p: Position) => void, countIn = true): Promise<number> {
    await Tone.start();
    this.stop();
    this.ensure(track);
    const tr = Tone.getTransport();
    tr.cancel();
    tr.PPQ = PPQ;
    tr.bpm.value = bpm;
    tr.position = 0;
    const lead = countIn ? TICKS_PER_BAR : 0;
    const at = (t: number) => `${Math.round(t)}i`;
    if (countIn) {
      for (let b = 0; b < 4; b++) {
        tr.schedule((time) => this.kit!.hit('click', time, b === 0 ? 0.9 : 0.6), at(b * PPQ));
        tr.schedule((time) => Tone.getDraw().schedule(() => onPosition({ bar: -1, beat: b, chord: -1 }), time), at(b * PPQ));
      }
    }
    for (const n of track.notes) {
      const tick = lead + n.tick;
      if (n.part === 'drums') tr.schedule((time) => this.kit!.hit(n.drum!, time, n.velocity), at(tick));
      else {
        const v = n.part === 'bass' ? this.bass! : this.comp!;
        const freqs = n.midis!.map((m) => Tone.Frequency(m, 'midi').toFrequency());
        tr.schedule((time) => v.synth.triggerAttackRelease(freqs, Tone.Ticks(Math.round(n.dur)).toSeconds(), time, n.velocity), at(tick));
      }
    }
    // Beat positions for the UI
    const chordAt = (tick: number) => track.chordStarts.filter((s) => s <= tick).length - 1;
    for (let t = 0; t < track.totalTicks; t += PPQ) {
      const pos: Position = { bar: Math.floor(t / TICKS_PER_BAR), beat: (t / PPQ) % 4, chord: chordAt(t) };
      tr.schedule((time) => Tone.getDraw().schedule(() => onPosition(pos), time), at(lead + t));
    }
    tr.loop = true;
    tr.loopStart = at(lead);
    tr.loopEnd = at(lead + track.totalTicks);
    const start = Tone.now() + 0.1;
    tr.start(start);
    this.playing = true;
    this.loopStartTime = start + (lead / PPQ) * (60 / bpm);
    this.loopSeconds = (track.totalTicks / PPQ) * (60 / bpm);
    return this.loopStartTime;
  }

  /** Mute/unmute one part without restarting. */
  setPart(part: BackingPart, volume: number) {
    this.applyMix({ ...this.mix, [part]: volume });
  }

  stop() {
    const tr = Tone.getTransport();
    tr.stop();
    tr.cancel();
    tr.loop = false;
    this.bass?.synth.releaseAll();
    this.comp?.synth.releaseAll();
    this.playing = false;
  }
}

export const backingPlayer = new BackingPlayer();

/**
 * Records the microphone while the band plays. The audio stays in this browser: it is kept in memory and,
 * if you keep the take, stored in IndexedDB. Latency is not compensated yet (use headphones).
 */
export class TakeRecorder {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  startedAt = 0;

  async start(): Promise<number> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
    this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    await Tone.start();
    this.rec.start();
    this.startedAt = Tone.now();
    return this.startedAt;
  }

  get active() {
    return this.rec?.state === 'recording';
  }

  stop(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const rec = this.rec;
      if (!rec) return reject(new Error('No se está grabando'));
      rec.onstop = () => {
        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
        this.rec = null;
        resolve(new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      rec.stop();
    });
  }
}
