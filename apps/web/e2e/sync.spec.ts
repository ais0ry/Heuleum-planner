import { expect, test } from '@playwright/test';
import { capture, freshStart, openTask } from './helpers';

// Cloud sync is covered by unit tests against an in-memory transport (packages/sync).
// Here we check what the user sees: two windows of the app on one device stay in step,
// and data survives a reload (local-first storage).
test('changes reach another open window and survive a reload', async ({ context }) => {
  const a = await context.newPage();
  await freshStart(a);
  await a.keyboard.press('2');
  const b = await context.newPage();
  await b.goto('/');
  await b.keyboard.press('2');

  await capture(a, 'Synced across windows today');
  await expect(openTask(b, 'Synced across windows')).toBeVisible();

  await a.reload();
  await a.keyboard.press('2');
  await expect(openTask(a, 'Synced across windows')).toBeVisible();

  await openTask(b, 'Synced across windows').click();
  await expect(openTask(a, 'Synced across windows')).toHaveCount(0);
});
