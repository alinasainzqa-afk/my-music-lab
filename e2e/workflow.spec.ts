import midiPkg from '@tonejs/midi';
import { Page, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const { Midi } = midiPkg; // CommonJS package under Node ESM

const score = (page: Page) => page.locator('.canvas .paper');
const notesInScore = (page: Page) => score(page).locator('g.note');

async function newProject(page: Page, title: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Proyecto nuevo' }).first().click();
  await page.locator('form.dialog input').first().fill(title);
  await page.getByRole('button', { name: 'Crear', exact: true }).click();
  await expect(score(page).locator('svg').first()).toBeVisible();
  await score(page).click({ position: { x: 5, y: 5 } }); // keyboard focus back on the score
}

async function chord(page: Page, text: string) {
  await page.keyboard.press('Control+k');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test('compose, harmonize, arrange, compare, reload and export', async ({ page }) => {
  await newProject(page, 'E2E Tune');
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await expect(notesInScore(page)).toHaveCount(4);

  // Chord symbols: cursor is now at m.2; go back to m.1 beat 1 for the first one
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await chord(page, 'C');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await chord(page, 'G7');
  await expect(score(page).locator('g.harm')).toHaveText(['C', 'G7']);

  // Save a version, then arrange a bass line from the chords
  page.once('dialog', (d) => d.accept('before bass'));
  await page.getByRole('button', { name: 'Guardar la actual como versión…' }).click();
  await expect(page.locator('.version')).toHaveCount(1);
  await page.getByRole('button', { name: 'Línea de bajo' }).click();
  await expect(page.locator('.track .name').filter({ hasText: 'Bajo – fundamental – quinta' })).toBeVisible();
  await expect(page.locator('.explain')).toContainText('Fundamental en el tiempo fuerte');

  // Compare the saved version with the current score
  await page.locator('.version').getByRole('button', { name: 'Comparar', exact: true }).click();
  const cmp = page.getByRole('dialog', { name: 'Comparar versiones' });
  await expect(cmp).toContainText('Parte agregada: Bajo – fundamental – quinta');
  await expect(cmp.locator('.compare-pane svg:not(.definition-scale)')).toHaveCount(2);
  await cmp.getByRole('button', { name: 'Cerrar' }).click();
  await expect(cmp).toHaveCount(0);

  // Persistence: reload and reopen
  await expect(page.getByText('Guardado localmente')).toBeVisible();
  await page.reload();
  await page.getByRole('cell', { name: 'E2E Tune', exact: true }).click();
  await expect(score(page).locator('g.harm')).toHaveText(['C', 'G7']);
  await expect(page.locator('.track .name').filter({ hasText: 'Bajo – fundamental – quinta' })).toBeVisible();

  // MusicXML export carries the harmony
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'MusicXML' }).click()]);
  const xml = readFileSync((await download.path())!, 'utf8');
  expect(xml).toContain('<harmony');
  expect(xml).toContain('<root-step>G</root-step>');
  expect(xml).toContain('<part-name>Bajo – fundamental – quinta</part-name>');
});

test('a value that crosses the barline is split and tied, and undo restores it', async ({ page }) => {
  await newProject(page, 'Ties');
  await page.keyboard.press('6'); // half
  await page.keyboard.press('.'); // dotted half
  await page.keyboard.press('c');
  await page.keyboard.press('6'); // half (dot toggles off when choosing a new value)
  await page.keyboard.press('d');
  await expect(page.locator('.statusbar, .status').getByText('Dividida en la barra de compás y ligada')).toBeVisible();
  await expect(notesInScore(page)).toHaveCount(3);
  await expect(score(page).locator('g.tie')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(notesInScore(page)).toHaveCount(1);
});

test('MIDI import opens as a draft until marked reviewed', async ({ page }) => {
  const m = new Midi();
  m.header.setTempo(100);
  const t = m.addTrack();
  t.name = 'Lead';
  [[67, 0], [69, 485], [71, 958], [72, 1440]].forEach(([midi, ticks]) => t.addNote({ midi, ticks, durationTicks: 450 }));
  await page.goto('/');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importar MIDI' }).click()]);
  await chooser.setFiles({ name: 'lead.mid', mimeType: 'audio/midi', buffer: Buffer.from(m.toArray()) });
  const banner = page.locator('.draft-banner');
  await expect(banner).toContainText('Importación en borrador');
  await expect(banner).toContainText('cuantizada a semicorcheas');
  await expect(notesInScore(page)).toHaveCount(4);
  await banner.getByRole('button', { name: 'Marcar como revisada' }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByText('Guardado localmente')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('cell', { name: 'lead', exact: true })).toBeVisible();
  await expect(page.locator('.tag.draft')).toHaveCount(0);
});
