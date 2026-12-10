/**
 * Round-trip latency: clicks are played through the speakers and recorded by the microphone through
 * the same capture path as studio takes. The delay between where each click was scheduled and where
 * it shows up in the recording is the offset recordings must be moved back by.
 */
import { EditError } from '../domain/operations';

export interface LatencyResult {
  ms: number;
  /** Clicks found / clicks played */
  detected: number;
  total: number;
  /** Median absolute deviation between clicks, ms: how consistent the measurement was */
  spreadMs: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * @param rec mono recording, sample 0 = capture start
 * @param clickFrames where each click was scheduled, in samples from capture start
 */
export function estimateLatency(rec: Float32Array, sampleRate: number, clickFrames: number[]): LatencyResult {
  let peak = 0;
  for (let i = 0; i < rec.length; i++) peak = Math.max(peak, Math.abs(rec[i]));
  if (peak < 0.01) throw new EditError('No se escuchó nada: subí el volumen de los parlantes, sacate los auriculares y acercá el micrófono.');

  // Noise floor: the level before the first click
  const pre = rec.subarray(0, Math.max(1, Math.min(rec.length, clickFrames[0] ?? rec.length)));
  const abs = Array.from(pre, Math.abs).sort((a, b) => a - b);
  const floor = abs[Math.floor(abs.length * 0.95)] ?? 0;
  const threshold = Math.max(floor * 4, peak * 0.3);
  if (threshold <= floor * 1.5) throw new EditError('Hay demasiado ruido para distinguir el clic. Probá en un lugar más silencioso.');

  const early = Math.round(0.05 * sampleRate);
  const lats: number[] = [];
  clickFrames.forEach((c, k) => {
    const lo = Math.max(0, c - early);
    const hi = Math.min(rec.length, c + Math.round(0.5 * sampleRate), (clickFrames[k + 1] ?? Infinity) - early);
    for (let i = lo; i < hi; i++)
      if (Math.abs(rec[i]) >= threshold) {
        lats.push(i - c);
        return;
      }
  });
  const total = clickFrames.length;
  if (lats.length < Math.ceil(total * 0.6)) throw new EditError(`Solo se detectaron ${lats.length} de ${total} clics. Subí el volumen de los parlantes y no uses auriculares durante la calibración.`);
  const m = median(lats);
  const spread = median(lats.map((x) => Math.abs(x - m)));
  const spreadMs = (spread / sampleRate) * 1000;
  if (spreadMs > 3) throw new EditError(`La medición no fue estable (varió ±${spreadMs.toFixed(1)} ms entre clics). Repetila sin ruido de fondo.`);
  return { ms: Math.round((m / sampleRate) * 10000) / 10, detected: lats.length, total, spreadMs: Math.round(spreadMs * 10) / 10 };
}

/** Click positions for a calibration run: n clicks, `every` seconds apart, starting at `first` seconds. */
export function calibrationClicks(sampleRate: number, n = 8, every = 0.5, first = 0.5): number[] {
  return Array.from({ length: n }, (_, i) => Math.round((first + i * every) * sampleRate));
}
