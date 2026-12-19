import { expect, test } from '@playwright/test';
import { capture, freshStart, openTask } from './helpers';

test('focus: start, pause, resume, end', async ({ page }) => {
  await freshStart(page);
  await page.keyboard.press('2');
  await capture(page, 'Deep work today');
  await page.keyboard.press('7');
  await page.getByRole('combobox').selectOption({ label: 'Deep work' });
  await page.getByRole('button', { name: 'Start focus' }).click();

  await expect(page.getByText('Deep work').first()).toBeVisible();
  await expect(page.getByText(/^2[45]:\d\d$/)).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.getByRole('button', { name: 'End session' }).click();
  await expect(page.getByRole('button', { name: 'Start focus' })).toBeVisible();
  await expect(page.getByText(/Sessions today/)).toContainText(': 1 ·');
});

test('island: shows the next task and completes it', async ({ context }) => {
  const main = await context.newPage();
  await freshStart(main);
  await main.keyboard.press('2');
  await capture(main, 'Island task today');

  const island = await context.newPage();
  await island.goto('/?view=island');
  await expect(island.getByText('Island task')).toBeVisible();
  await island.getByText('Island task').hover();
  await island.getByRole('button', { name: 'Done' }).click();

  await expect(openTask(main, 'Island task')).toHaveCount(0);
});
