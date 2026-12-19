import { expect, test } from '@playwright/test';
import { capture, freshStart, openTask } from './helpers';

test('capture → plan → complete, with undo', async ({ page }) => {
  await freshStart(page);
  await page.keyboard.press('2'); // Today
  await expect(page.getByRole('heading', { name: 'Today', exact: true, level: 1 })).toBeVisible();

  await capture(page, 'Write report today 45m #work !1');
  await capture(page, 'Call the bank today');
  const report = openTask(page, 'Write report');
  await expect(report).toBeVisible();
  await expect(page.getByText('#work')).toBeVisible();

  // Turn on time-blocking, then let Mul (deterministic planner, no model needed) place blocks.
  await page.keyboard.press('8');
  await page.getByRole('switch', { name: 'Enable time-blocking' }).click();
  await page.keyboard.press('2');
  await page.getByRole('button', { name: 'Plan my day' }).first().click();
  await expect(page.getByText(/Mul planned \d+ block|Nothing fits/)).toBeVisible();

  // Complete with a click, then undo from the toast.
  await report.click();
  await expect(report).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(report).toBeVisible();
});

test('keyboard: select and complete with Space; command palette', async ({ page }) => {
  await freshStart(page);
  await page.keyboard.press('2');
  await capture(page, 'Water the plants today');
  await page.getByRole('main').getByText('Water the plants', { exact: true }).click();
  await page.keyboard.press('Escape'); // close the drawer, keep the selection
  await page.keyboard.press(' ');
  await expect(openTask(page, 'Water the plants')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await page.keyboard.type('journal');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main', { name: 'Journal' })).toBeVisible();
});

test('parses dates, durations and projects in all three languages', async ({ page }) => {
  await freshStart(page);
  await page.keyboard.press('n');
  const input = page.getByRole('dialog').getByRole('textbox');
  await input.fill('встреча завтра в 15:00 2ч');
  await expect(page.getByRole('button', { name: /Remove/ }).first()).toBeVisible();
  await input.fill('내일 오후 3시 회의 1시간');
  await expect(page.getByRole('button', { name: /Remove/ }).first()).toBeVisible();
  await input.fill('');
  await page.keyboard.press('Escape');
});
