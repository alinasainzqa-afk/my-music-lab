import { expect, test } from '@playwright/test';

// A synthetic microphone (Chromium's fake device: a beeping tone) so recording runs headless
test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
  permissions: ['microphone'],
});

test('improvise over a style, record a take, develop the progression into a project with a song form', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('Improvisation').click();

  // Default: 12-bar blues in A, explained
  const timeline = page.getByRole('region', { name: 'Chord timeline' });
  await expect(timeline.locator('.tl-chord')).toHaveCount(9);
  await expect(timeline.locator('.tl-chord').first()).toContainText('I7');
  await expect(page.getByRole('region', { name: 'Scale overlay' })).toContainText('blues scale');

  // Build a ii–V–I in F with the jazz style
  await page.getByLabel('Style').selectOption('jazz-swing');
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByLabel('Key').selectOption({ label: 'F major' });
  for (const c of ['ii7', 'V7', 'Imaj7']) {
    await page.getByLabel('Add chord').fill(c);
    await page.getByLabel('Add chord').press('Enter');
  }
  await expect(timeline.locator('.tl-sym')).toHaveText(['Gm7', 'C7', 'Fmaj7']);
  await expect(timeline.locator('.tl-num')).toHaveText(['ii7', 'V7', 'Imaj7']);
  await page.getByLabel('Add chord').fill('Xyz');
  await page.getByLabel('Add chord').press('Enter');
  await expect(page.locator('.error-text')).toContainText('not a chord symbol');

  // The overlay explains the V7: same notes as the key, Mixolydian from C
  await timeline.locator('.tl-chord').nth(1).click();
  await expect(page.locator('.overlay .reason')).toContainText('♭7 of C Mixolydian (B♭) is the 7th of the V7');
  await page.getByRole('button', { name: 'Guitar', exact: true }).click();
  await expect(page.locator('svg[aria-label="guitar fingerboard"] .fb-note.root').first()).toBeVisible();

  // Record a take over the band (fake microphone), then stop
  await page.getByRole('button', { name: /Record/ }).click();
  await expect(page.locator('.beat-row')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /Stop recording/ }).click();
  await expect(page.locator('.take')).toHaveCount(1);
  await expect(page.locator('.notice')).toContainText('Nothing was uploaded');

  // Save the progression as an idea, go to Composition
  await page.getByRole('button', { name: 'Save progression as an idea' }).click();
  await page.locator('.take').getByRole('button', { name: 'Save as idea' }).click();
  await page.getByTitle('Composition').click();
  const ideas = page.getByRole('region', { name: 'Ideas' });
  await expect(ideas.locator('.idea')).toHaveCount(2);
  const prog = ideas.locator('.idea', { has: page.locator('select.kind option:checked', { hasText: 'progression' }) });
  await expect(prog.locator('.chip')).toHaveText(['Gm7', 'C7', 'Fmaj7']);

  // Develop it: chords, empty violin staff, walking bass, twice through
  await prog.getByRole('button', { name: 'Develop into a project…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Develop into a project' });
  await dlg.locator('input').first().fill('Blue Fmaj');
  await dlg.getByRole('button', { name: 'Create project' }).click();
  const form = page.getByRole('region', { name: 'Song form' });
  await expect(form.getByLabel('Project')).toHaveValue(/.+/);
  await expect(form).toContainText('6 measures · F major');

  // Song form: A at m.1, B at m.4 (the second time through); duplicate A; undo
  await form.getByLabel('New section name').fill('A');
  await form.getByLabel('Section start measure').fill('1');
  await form.getByRole('button', { name: 'Mark' }).click();
  await form.getByLabel('New section name').fill('B');
  await form.getByLabel('Section start measure').fill('4');
  await form.getByRole('button', { name: 'Mark' }).click();
  await expect(form.locator('.section-row')).toHaveCount(2);
  await expect(form.getByRole('group', { name: 'Section A' }).locator('.chip').first()).toContainText('Gm7 ii7');
  await form.getByRole('group', { name: 'Section A' }).getByRole('button', { name: 'Duplicate' }).click();
  await expect.poll(() => form.locator('.sec-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['A', 'A′', 'B']);
  await expect(form).toContainText('9 measures');
  await form.getByRole('button', { name: 'Undo' }).click();
  await expect(form.locator('.section-row')).toHaveCount(2);

  // Move B before A, and it persists (sections are part of the score)
  await form.getByRole('button', { name: 'Move B up' }).click();
  await expect(form.locator('.sec-name').first()).toHaveValue('B');
  await page.reload();
  await page.getByTitle('Composition').click();
  await expect(page.getByRole('region', { name: 'Song form' }).locator('.sec-name')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Song form' }).locator('.sec-name').first()).toHaveValue('B');

  // The editor engraves the sections as rehearsal marks
  await page.getByRole('region', { name: 'Song form' }).getByRole('button', { name: 'Open in the editor' }).click();
  await expect(page.locator('.canvas .paper svg g.reh').first()).toBeVisible();

  // The take survived the reload too (stored locally)
  await page.getByTitle('Improvisation').click();
  await expect(page.locator('.take')).toHaveCount(1);
});
