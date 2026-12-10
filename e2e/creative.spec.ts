import { expect, test } from '@playwright/test';

// A synthetic microphone (Chromium's fake device: a beeping tone) so recording runs headless
test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
  permissions: ['microphone'],
});

test('improvise over a style, record a take, develop the progression into a project with a song form', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('Improvisación').click();

  // Default: 12-bar blues in A, explained
  const timeline = page.getByRole('region', { name: 'Línea de acordes' });
  await expect(timeline.locator('.tl-chord')).toHaveCount(9);
  await expect(timeline.locator('.tl-chord').first()).toContainText('I7');
  await expect(page.getByRole('region', { name: 'Escalas sobre el acorde' })).toContainText('escala de blues');

  // Build a ii–V–I in F with the jazz style
  await page.getByLabel('Estilo').selectOption('jazz-swing');
  await page.getByRole('button', { name: 'Vaciar' }).click();
  await page.getByLabel('Tonalidad').selectOption({ label: 'Fa mayor' });
  for (const c of ['ii7', 'V7', 'Imaj7']) {
    await page.getByLabel('Agregar acorde').fill(c);
    await page.getByLabel('Agregar acorde').press('Enter');
  }
  await expect(timeline.locator('.tl-sym')).toHaveText(['Gm7', 'C7', 'Fmaj7']);
  await expect(timeline.locator('.tl-num')).toHaveText(['ii7', 'V7', 'Imaj7']);
  await page.getByLabel('Agregar acorde').fill('Xyz');
  await page.getByLabel('Agregar acorde').press('Enter');
  await expect(page.locator('.error-text')).toContainText('no es un cifrado');

  // The overlay explains the V7: same notes as the key, Mixolydian from C
  await timeline.locator('.tl-chord').nth(1).click();
  await expect(page.locator('.overlay .reason')).toContainText('La ♭7 de Do mixolidio (Si♭) es la 7ª del V7');
  await page.getByRole('button', { name: 'Guitarra', exact: true }).click();
  await expect(page.locator('svg[aria-label="diapasón de guitarra"] .fb-note.root').first()).toBeVisible();

  // Record a take over the band (fake microphone), then stop
  await page.getByRole('button', { name: /^● Grabar/ }).click();
  await expect(page.locator('.beat-row')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /Detener grabación/ }).click();
  await expect(page.locator('.take')).toHaveCount(1);
  await expect(page.locator('.notice')).toContainText('No se subió nada');

  // Save the progression as an idea, go to Composition
  await page.getByRole('button', { name: 'Guardar la progresión como idea' }).click();
  await page.locator('.take').getByRole('button', { name: 'Guardar como idea' }).click();
  await page.getByTitle('Composición').click();
  const ideas = page.getByRole('region', { name: 'Ideas' });
  await expect(ideas.locator('.idea')).toHaveCount(2);
  const prog = ideas.locator('.idea', { has: page.locator('select.kind option:checked', { hasText: 'progresión' }) });
  await expect(prog.locator('.chip')).toHaveText(['Gm7', 'C7', 'Fmaj7']);

  // Develop it: chords, empty violin staff, walking bass, twice through
  await prog.getByRole('button', { name: 'Desarrollar en un proyecto…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Desarrollar en un proyecto' });
  await dlg.locator('input').first().fill('Blue Fmaj');
  await dlg.getByRole('button', { name: 'Crear proyecto' }).click();
  const form = page.getByRole('region', { name: 'Forma del tema' });
  await expect(form.getByLabel('Proyecto')).toHaveValue(/.+/);
  await expect(form).toContainText('6 compases · Fa mayor');

  // Song form: A at m.1, B at m.4 (the second time through); duplicate A; undo
  await form.getByLabel('Nombre de la sección nueva').fill('A');
  await form.getByLabel('Compás de inicio de la sección').fill('1');
  await form.getByRole('button', { name: 'Marcar', exact: true }).click();
  await form.getByLabel('Nombre de la sección nueva').fill('B');
  await form.getByLabel('Compás de inicio de la sección').fill('4');
  await form.getByRole('button', { name: 'Marcar', exact: true }).click();
  await expect(form.locator('.section-row')).toHaveCount(2);
  await expect(form.getByRole('group', { name: 'Sección A' }).locator('.chip').first()).toContainText('Gm7 ii7');
  await form.getByRole('group', { name: 'Sección A' }).getByRole('button', { name: 'Duplicar' }).click();
  await expect.poll(() => form.locator('.sec-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['A', 'A′', 'B']);
  await expect(form).toContainText('9 compases');
  await form.getByRole('button', { name: 'Deshacer' }).click();
  await expect(form.locator('.section-row')).toHaveCount(2);

  // Move B before A, and it persists (sections are part of the score)
  await form.getByRole('button', { name: 'Subir B' }).click();
  await expect(form.locator('.sec-name').first()).toHaveValue('B');
  await page.reload();
  await page.getByTitle('Composición').click();
  await expect(page.getByRole('region', { name: 'Forma del tema' }).locator('.sec-name')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Forma del tema' }).locator('.sec-name').first()).toHaveValue('B');

  // The editor engraves the sections as rehearsal marks
  await page.getByRole('region', { name: 'Forma del tema' }).getByRole('button', { name: 'Abrir en el editor' }).click();
  await expect(page.locator('.canvas .paper svg g.reh').first()).toBeVisible();

  // The take survived the reload too (stored locally)
  await page.getByTitle('Improvisación').click();
  await expect(page.locator('.take')).toHaveCount(1);
});
