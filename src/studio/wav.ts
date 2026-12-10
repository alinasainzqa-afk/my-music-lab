/** PCM WAV writing (RIFF, little-endian), 16- or 24-bit integer. */

export type BitDepth = 16 | 24;

export interface WavResult {
  bytes: Uint8Array<ArrayBuffer>;
  /** Samples that went past full scale and were clipped */
  clipped: number;
}

export function encodeWav(channels: Float32Array[], sampleRate: number, bits: BitDepth = 16): WavResult {
  if (!channels.length) throw new Error('No hay canales para exportar');
  const frames = channels[0].length;
  const nch = channels.length;
  const bps = bits / 8;
  const dataBytes = frames * nch * bps;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, nch, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * nch * bps, true);
  v.setUint16(32, nch * bps, true);
  v.setUint16(34, bits, true);
  str(36, 'data');
  v.setUint32(40, dataBytes, true);

  const full = bits === 16 ? 0x8000 : 0x800000;
  let clipped = 0;
  let o = 44;
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < nch; c++) {
      let x = channels[c][i];
      if (x > 1 || x < -1) {
        clipped++;
        x = x > 1 ? 1 : -1;
      }
      // asymmetric integer range: −full … full − 1
      const n = Math.max(-full, Math.min(full - 1, Math.round(x * full)));
      if (bits === 16) v.setInt16(o, n, true);
      else {
        v.setUint8(o, n & 0xff);
        v.setUint8(o + 1, (n >> 8) & 0xff);
        v.setUint8(o + 2, (n >> 16) & 0xff);
      }
      o += bps;
    }
  return { bytes: new Uint8Array(buf), clipped };
}

/** Highest absolute sample in dBFS (−Infinity for silence) */
export function peakDbfs(channels: Float32Array[]): number {
  let m = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) m = Math.max(m, Math.abs(ch[i]));
  return m === 0 ? -Infinity : 20 * Math.log10(m);
}
