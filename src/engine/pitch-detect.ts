/**
 * Monophonic pitch detection (YIN, de Cheveigné & Kawahara 2002) for the singing drill.
 * Runs on raw samples from the microphone inside the browser tab; nothing is stored or sent.
 */

export interface PitchReading {
  /** Hz */
  frequency: number;
  /** Fractional MIDI note number */
  midi: number;
  /** 0–1, higher is clearer (1 − YIN aperiodicity) */
  clarity: number;
}

export function freqToMidi(f: number): number {
  return 69 + 12 * Math.log2(f / 440);
}

/**
 * Returns null for silence or unvoiced input. `minHz`/`maxHz` bound the search to singing range.
 */
export function detectPitch(buf: Float32Array, sampleRate: number, minHz = 70, maxHz = 1100, threshold = 0.12): PitchReading | null {
  // Silence gate
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.01) return null;

  const maxTau = Math.min(Math.floor(sampleRate / minHz), Math.floor(buf.length / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  const W = buf.length - maxTau;
  const d = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      const x = buf[i] - buf[i + tau];
      sum += x * x;
    }
    d[tau] = sum;
  }
  // Cumulative mean normalized difference
  const cmnd = new Float32Array(maxTau + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += d[tau];
    cmnd[tau] = running ? (d[tau] * tau) / running : 1;
  }
  // Absolute threshold: first dip below threshold, then its local minimum
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= maxTau && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;
  // Parabolic interpolation for sub-sample accuracy
  let better = tau;
  if (tau > 1 && tau < maxTau) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const denom = a + c - 2 * b;
    if (denom) better = tau + (a - c) / (2 * denom);
  }
  const frequency = sampleRate / better;
  return { frequency, midi: freqToMidi(frequency), clarity: 1 - cmnd[tau] };
}

/**
 * Stability tracker: reports a pitch once readings stay within ±35 cents of their median for
 * `holdMs`. Used to decide when the singer is "holding" a note.
 */
export class HoldDetector {
  private readings: { t: number; midi: number }[] = [];
  constructor(private holdMs = 900) {}

  push(t: number, r: PitchReading | null): number | null {
    if (!r || r.clarity < 0.8) {
      this.readings = [];
      return null;
    }
    // A reading more than 35 cents from the current run's median starts a new run.
    if (this.readings.length && Math.abs(r.midi - this.median()) > 0.35) this.readings = [];
    this.readings.push({ t, midi: r.midi });
    const span = t - this.readings[0].t;
    const median = this.median();
    return span >= this.holdMs ? median : null;
  }

  private median(): number {
    const sorted = this.readings.map((x) => x.midi).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  reset() {
    this.readings = [];
  }
}
