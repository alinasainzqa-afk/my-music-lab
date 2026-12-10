import { expect, test } from '@playwright/test';

test('academy seeds from the brief, drills record evidence that survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('Academy').click();

  // Seeded from the brief: skills known three years ago show as "to refresh", never as percentages
  const recs = page.getByRole('region', { name: 'Recommended now' });
  await expect(recs.locator('.rec').first()).toContainText('3 years ago');
  await expect(page.locator('.academy')).not.toContainText('%');

  // Lessons move familiarity only
  const tritone = page.locator('.concept', { hasText: 'Tritone' });
  await expect(tritone.locator('.status')).toHaveText('New');
  await tritone.locator('.concept-head').click();
  await tritone.getByRole('button', { name: 'Mark lesson as read' }).click();
  await expect(tritone.getByRole('button', { name: 'Marked as read today' })).toBeDisabled();
  await expect(tritone.locator('.dims')).toContainText('Familiarity');

  // Practice from a recommendation: answer three interval questions with the keyboard
  await recs.getByRole('button', { name: 'Practice: Intervals' }).click();
  const question = page.getByRole('region', { name: 'Question' });
  for (let i = 0; i < 3; i++) {
    await expect(question.locator('.answers .btn').first()).toBeEnabled();
    await page.keyboard.press('1');
    await expect(question.getByRole('status')).toContainText('Counts as evidence for');
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.toolbar')).toContainText('of 3 right');
  await expect(page.locator('.drill.active')).toContainText('of last 3 right');

  // Note reading: Verovio renders one note; a letter key answers it
  await page.locator('.drill', { hasText: 'Note reading' }).click();
  await expect(page.locator('.reading-note svg g.note')).toHaveCount(1);
  await page.keyboard.press('c');
  await expect(question.getByRole('status')).toBeVisible();

  // Everything is in IndexedDB: reload and it is still there
  await page.reload();
  await page.getByTitle('Ear training').click();
  await expect(page.locator('.drill', { hasText: 'Intervals' })).toContainText('of last 3 right');
  await page.getByTitle('Academy').click();
  await expect(page.locator('.concept', { hasText: 'Tritone' }).locator('.dims')).toContainText('Familiarity');

  // Profile: the brief's self-assessment is listed once (seeded exactly once)
  await page.getByTitle('Profile').click();
  await expect(page.locator('.self-table tbody tr:not(.add-row)')).toHaveCount(14);
});
