import { test, expect } from '@playwright/test';
import { readSeed } from './fixtures';
import { slowNavigations } from './helpers';

/**
 * The navigation cover: a page that takes a while to arrive is replaced by a
 * spinner rather than leaving the old screen up. See app/RouteProgress.tsx.
 */
const seed = readSeed();
const cover = (p: import('@playwright/test').Page) =>
  p.getByRole('status', { name: 'Loading page' });

test('a slow navigation swaps the page for a spinner until it lands', async ({
  page,
}) => {
  await page.goto(`/notes/${seed.songId}/practice`);
  await slowNavigations(page);
  await page.getByRole('link', { name: 'Live', exact: true }).click();

  await expect(cover(page)).toBeVisible();
  await expect(page.locator('main')).toBeHidden();

  await expect(page).toHaveURL(/\/live/);
  await expect(cover(page)).toHaveCount(0);
});

/**
 * The promise is "nothing for the first 150ms" (the delay in globals.css), not
 * "navigations are fast": on a slow CI runner the page can take longer than
 * that to land, and the cover then rightly starts to fade in. So this times
 * the cover's first visible frame against the click.
 */
test('a navigation shows no cover for its first 150ms', async ({ page }) => {
  await page.goto(`/notes/${seed.songId}/practice`);
  await page.evaluate(() => {
    const w = window as unknown as { clickAt?: number; coverAt?: number };
    document.addEventListener(
      'click',
      () => (w.clickAt ??= performance.now()),
      true,
    );
    const tick = () => {
      const el = document.querySelector('.route-cover');
      if (w.coverAt === undefined && el && getComputedStyle(el).opacity !== '0')
        w.coverAt = performance.now();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByRole('link', { name: 'Live', exact: true }).click();
  await expect(page).toHaveURL(/\/live/);

  const { clickAt, coverAt } = await page.evaluate(() => {
    const w = window as unknown as { clickAt?: number; coverAt?: number };
    return { clickAt: w.clickAt, coverAt: w.coverAt };
  });
  // Still the same document: a full reload would make this pass vacuously.
  expect(clickAt).toBeDefined();
  if (coverAt !== undefined) {
    expect(coverAt - clickAt!).toBeGreaterThanOrEqual(150);
  }
});

test('a tap dismisses a cover that has outstayed its navigation', async ({
  page,
}) => {
  await page.goto(`/notes/${seed.songId}/practice`);
  // A navigation that never lands.
  await page.route(
    (url) => url.searchParams.has('_rsc'),
    () => new Promise(() => {}),
  );
  await page.getByRole('link', { name: 'Live', exact: true }).click();
  await expect(cover(page)).toBeVisible();

  // Its background, not the ring: a spinning element never holds still
  // enough for a click.
  await page.locator('.route-cover').click({ position: { x: 10, y: 10 } });
  await expect(cover(page)).toHaveCount(0);
  await expect(page.locator('main')).toBeVisible();
});
