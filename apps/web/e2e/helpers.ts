import { expect, type Page } from '@playwright/test';

/** Fresh app, through onboarding without sample tasks. */
export async function freshStart(page: Page, path = '/') {
  await page.goto(path);
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('switch', { name: 'Add a few sample tasks' }).click();
  await page.getByRole('button', { name: 'Start flowing' }).click();
  // Shortcuts switch on once onboarding has closed.
  await expect(page.getByRole('button', { name: 'Start flowing' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function capture(page: Page, text: string) {
  await page.keyboard.press('n');
  const input = page.getByRole('dialog').getByRole('textbox');
  await expect(input).toBeFocused();
  await input.fill(text);
  await input.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Completed tasks leave the open list (they move to the collapsed "Done" group). */
export const openTask = (page: Page, title: string) =>
  page.getByRole('checkbox', { name: `Complete: ${title}`, checked: false });
