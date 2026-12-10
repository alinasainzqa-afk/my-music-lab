import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { encodeWav } from '../src/studio/wav';

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
  permissions: ['microphone'],
});

/** Stereo test tone (2 s by default): 440 Hz left, 660 Hz right, at 48 kHz (the browser resamples if its rate differs) */
function tone(secs = 2): Buffer {
  const sr = 48000;
  const L = new Float32Array(sr * secs).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr));
  const R = new Float32Array(sr * secs).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 660 * i) / sr));
  return Buffer.from(encodeWav([L, R], sr, 16).bytes);
}

function readWav(b: Buffer) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const ch = v.getUint16(22, true), sr = v.getUint32(24, true), bits = v.getUint16(34, true), data = v.getUint32(40, true);
  const frames = data / ch / (bits / 8);
  const sample = (frame: number, c = 0) => {
    const o = 44 + (frame * ch + c) * (bits / 8);
    return bits === 16 ? v.getInt16(o, true) / 32768 : (((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) << 8) >> 8) / 8388608;
  };
  return { ch, sr, bits, frames, sample };
}

test('import a phone recording, arrange, loop, export the mixdown, record a take, survive a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('Estudio').click();
  await expect(page.getByText('Guardado localmente')).toBeVisible();

  // Import: decoded, on its own track (the empty armed track is reused), with a waveform
  await page.getByLabel('Importar audio').setInputFiles({ name: 'tono.wav', mimeType: 'audio/wav', buffer: tone() });
  const clip = page.getByLabel('Clip tono');
  await expect(clip).toBeVisible();
  await expect(clip.locator('polygon').first()).toBeAttached();
  await expect(page.getByRole('status')).toContainText('importado');
  await expect(page.locator('.st-row[role="group"]')).toHaveCount(1);

  // Move it to 1 s with the inspector (zoom 40 px/s)
  await clip.click();
  const insp = page.getByRole('region', { name: 'Inspector de clip' });
  await insp.getByLabel('Inicio').fill('1');
  await insp.getByLabel('Inicio').press('Enter');
  await expect(clip).toHaveCSS('left', '40px');

  // Split at the cursor (2 s), then undo
  const ruler = page.getByLabel('Regla');
  const box = (await ruler.boundingBox())!;
  await page.mouse.click(box.x + 2 * 40 + 1, box.y + 10); // snaps to the beat at 2.0 s (♩=90)
  await expect(page.getByLabel('Posición')).toHaveText('0:02.00');
  await clip.click({ position: { x: 5, y: 30 } });
  await page.keyboard.press('s');
  await expect(page.locator('.st-clip')).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.st-clip')).toHaveCount(1);

  // Loop the clip 3 times: 2 s × 3 = 240 px
  await clip.click({ position: { x: 5, y: 30 } });
  await insp.getByLabel('Repeticiones').fill('3');
  await insp.getByLabel('Repeticiones').press('Enter');
  await expect(clip).toHaveCSS('width', '240px');
  await expect(clip).toContainText('×3');

  // Mixdown: silence before 1 s, the tone from 1 s to 7 s, left ≠ right
  await page.getByRole('button', { name: /Exportar/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Exportar' });
  const [wavDl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Mezcla en WAV' }).click()]);
  const wav = readWav(readFileSync((await wavDl.path())!));
  expect([wav.ch, wav.bits]).toEqual([2, 24]);
  expect(Math.abs(wav.frames - 7 * wav.sr)).toBeLessThanOrEqual(1);
  const peak = (from: number, to: number, c: number) => { let m = 0; for (let i = Math.round(from * wav.sr); i < Math.round(to * wav.sr); i++) m = Math.max(m, Math.abs(wav.sample(i, c))); return m; };
  expect(peak(0, 0.99, 0)).toBe(0);
  expect(peak(1.01, 6.99, 0)).toBeGreaterThan(0.45);
  expect(peak(1.01, 6.99, 0)).toBeLessThan(0.55);
  expect(wav.sample(Math.round(1.5 * wav.sr) + 3, 0)).not.toBeCloseTo(wav.sample(Math.round(1.5 * wav.sr) + 3, 1), 3);
  await expect(dlg.getByRole('status')).toContainText('WAV de 7.0 s');

  await dlg.getByRole('button', { name: 'Cerrar' }).click();

  // Record on a new armed track with the fake microphone (latency set by hand)
  await page.getByLabel('Latencia en milisegundos').fill('20');
  await page.getByRole('button', { name: 'Pista', exact: true }).click();
  await expect(page.locator('.st-row[role="group"]')).toHaveCount(2);
  await page.getByLabel('Armar Pista 2 para grabar').click();
  await page.getByLabel('Al principio').click();
  await page.getByRole('button', { name: /^● Grabar/ }).click();
  await expect(page.getByRole('button', { name: /Detener grabación/ })).toBeVisible();
  await page.waitForTimeout(4500); // one bar of count-in at ♩=90 (2.7 s), then ~1.8 s of take
  await page.getByRole('button', { name: /Detener grabación/ }).click();
  await expect(page.getByRole('status')).toContainText('Toma guardada');
  await expect(page.getByRole('status')).toContainText('20 ms');
  const take = page.getByRole('group', { name: 'Pista Pista 2' }).locator('.st-clip');
  await expect(take).toHaveCount(1);
  await expect(take).toHaveCSS('left', '0px'); // the count-in is trimmed: the take starts at the timeline start
  await expect(page.getByRole('list', { name: 'Grabaciones' }).locator('li')).toHaveCount(2);

  // Everything is saved locally and comes back after a reload
  await expect(page.getByText('Guardado localmente')).toBeVisible();
  await page.reload();
  await page.getByTitle('Estudio').click();
  await expect(page.locator('.st-clip')).toHaveCount(2);
  await expect(page.getByLabel('Clip tono')).toContainText('×3');
  await expect(page.getByLabel('Latencia en milisegundos')).toHaveValue('20');
});

test('a recording used in a session cannot be deleted from Improvisation', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('Estudio').click();
  await page.getByLabel('Importar audio').setInputFiles({ name: 'frase.wav', mimeType: 'audio/wav', buffer: tone() });
  await expect(page.getByLabel('Clip frase')).toBeVisible();
  await expect(page.getByText('Guardado localmente')).toBeVisible();
  await page.getByTitle('Improvisación').click();
  page.once('dialog', (d) => d.accept());
  await page.locator('.take', { hasText: 'frase' }).getByRole('button', { name: 'Borrar toma' }).click();
  await expect(page.locator('.notice')).toContainText('la usa la sesión del Estudio');
  await expect(page.locator('.take', { hasText: 'frase' })).toHaveCount(1);
});

// Kept short: Edge under Playwright cancels downloads of a few MB in this environment (see STATUS)
test('REAPER bundle: project with one item per loop pass, the source as WAV, a stem per track and the mixdown', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('Estudio').click();
  await page.getByLabel('Importar audio').setInputFiles({ name: 'riff.wav', mimeType: 'audio/wav', buffer: tone(0.5) });
  const clip = page.getByLabel('Clip riff');
  await clip.click();
  const insp = page.getByRole('region', { name: 'Inspector de clip' });
  await insp.getByLabel('Repeticiones').fill('3');
  await insp.getByLabel('Repeticiones').press('Enter');
  await expect(clip).toContainText('×3');
  await page.getByRole('button', { name: /Exportar/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Exportar' });
  await dlg.getByLabel('Resolución').selectOption('16');
  const [zipDl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: /REAPER/ }).click()]);
  expect(zipDl.suggestedFilename()).toMatch(/REAPER\.zip$/);
  const zip = readFileSync((await zipDl.path())!);
  expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
  const text = zip.toString('latin1');
  expect(text).toContain('<REAPER_PROJECT');
  expect(text.match(/<ITEM/g)).toHaveLength(3);
  expect(text).toMatch(/FILE "media\/riff \([^)]+\)\.wav"/);
  expect(text).toContain('stems/01 riff.wav');
  expect(text).toContain(' - mezcla.wav');
  await expect(dlg.getByRole('status')).toContainText('ZIP con 4 archivos');
});
