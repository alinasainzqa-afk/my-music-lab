/**
 * Live microphone pitch for the singing drill. Audio is analysed in memory, frame by frame, and
 * discarded: nothing is recorded, stored or sent (PRODUCT_REQUIREMENTS: no uploads without consent).
 */
import { PitchReading, detectPitch } from './pitch-detect';

export class MicPitch {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private raf = 0;

  get active() {
    return !!this.stream;
  }

  async start(onReading: (r: PitchReading | null, t: number) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not offer microphone access.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 4096;
    src.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const sr = this.ctx.sampleRate;
    let last = 0;
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      if (t - last < 45) return;
      last = t;
      analyser.getFloatTimeDomainData(buf);
      onReading(detectPitch(buf, sr), t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((tr) => tr.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
