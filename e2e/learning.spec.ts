import { expect, test } from '@playwright/test';

test('academy seeds from the brief, drills record evidence that survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('Academia').click();

  // Seeded from the brief: skills known three years ago show as "to refresh", never as percentages
  const recs = page.getByRole('region', { name: 'Recomendado ahora' });
  await expect(recs.locator('.rec').first()).toContainText('hace 3 años');
  await expect(page.locator('.academy')).not.toContainText('%');

  // Lessons move familiarity only
  const tritone = page.locator('.concept', { hasText: 'Tritono' });
  await expect(tritone.locator('.status')).toHaveText('Nuevo');
  await tritone.locator('.concept-head').click();
  await tritone.getByRole('button', { name: 'Marcar la lección como leída' }).click();
  await expect(tritone.getByRole('button', { name: 'Marcada como leída hoy' })).toBeDisabled();
  await expect(tritone.locator('.dims')).toContainText('Familiaridad');

  // Practice from a recommendation: answer three interval questions with the keyboard
  await recs.getByRole('button', { name: 'Practicar: Intervalos' }).click();
  const question = page.getByRole('region', { name: 'Pregunta' });
  for (let i = 0; i < 3; i++) {
    await expect(question.locator('.answers .btn').first()).toBeEnabled();
    await page.keyboard.press('1');
    await expect(question.getByRole('status')).toContainText('Cuenta como dato para');
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.toolbar')).toContainText(' de 3 bien');
  await expect(page.locator('.drill.active')).toContainText('de las últimas 3 bien');

  // Note reading: Verovio renders one note; a letter key answers it
  await page.locator('.drill', { hasText: 'Lectura de notas' }).click();
  await expect(page.locator('.reading-note svg g.note')).toHaveCount(1);
  await page.keyboard.press('c');
  await expect(question.getByRole('status')).toBeVisible();

  // Everything is in IndexedDB: reload and it is still there
  await page.reload();
  await page.getByTitle('Entrenamiento auditivo').click();
  await expect(page.locator('.drill', { hasText: 'Intervalos' })).toContainText('de las últimas 3 bien');
  await page.getByTitle('Academia').click();
  await expect(page.locator('.concept', { hasText: 'Tritono' }).locator('.dims')).toContainText('Familiaridad');

  // Profile: the brief's self-assessment is listed once (seeded exactly once)
  await page.getByTitle('Perfil').click();
  await expect(page.locator('.self-table tbody tr:not(.add-row)')).toHaveCount(14);
});
