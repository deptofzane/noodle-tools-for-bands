import { test, expect, type Page } from '@playwright/test';

/**
 * Turning push on when the server can't store the subscription.
 *
 * Headless Chromium has no push service and reports notifications as denied
 * whatever is granted, so both are stubbed: permission as granted, and
 * `PushManager` with a subscription kept in localStorage — standing in for the
 * browser's own, which outlives a reload. The toggle reads its state from
 * `getSubscription`, so a subscription left behind after a failed save shows
 * "on" at the next load for a device the server will never push to.
 */
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
    const KEY = 'e2e:push-sub';
    const endpoint = 'https://fcm.googleapis.com/fcm/send/e2e-device';
    const fake = () =>
      ({
        endpoint,
        toJSON: () => ({
          endpoint,
          keys: { p256dh: 'e2e-p256dh', auth: 'e2e-auth' },
        }),
        unsubscribe: async () => {
          localStorage.removeItem(KEY);
          return true;
        },
      }) as unknown as PushSubscription;
    PushManager.prototype.subscribe = async () => {
      localStorage.setItem(KEY, '1');
      return fake();
    };
    PushManager.prototype.getSubscription = async () =>
      localStorage.getItem(KEY) ? fake() : null;
  });
});

/** Settings › Notifications, once the service worker is registered. */
async function openToggle(page: Page) {
  await page.goto('/settings?tab=notifications');
  await page.waitForFunction(
    () => navigator.serviceWorker?.controller != null,
    undefined,
    { timeout: 60_000 },
  );
  // The hook reads the registration on mount, so load once more now there is one.
  await page.reload();
}

test('a subscription the server rejected is not left looking "on"', async ({
  page,
}) => {
  await page.route('**/api/push/subscribe', (route) =>
    route.fulfill({ status: 500, body: '{}' }),
  );
  await openToggle(page);

  const saved = page.waitForResponse('**/api/push/subscribe');
  await page.getByRole('button', { name: 'Enable' }).click();
  await saved;
  await expect(page.getByRole('button', { name: 'Enable' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Enable' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn off' })).toHaveCount(0);
});

/** The control for the test above: when the save works, "on" does persist. */
test('a subscription the server stored stays on across a reload', async ({
  page,
}) => {
  await openToggle(page);

  const saved = page.waitForResponse('**/api/push/subscribe');
  await page.getByRole('button', { name: 'Enable' }).click();
  expect((await saved).status()).toBe(201);
  await expect(page.getByRole('button', { name: 'Turn off' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Turn off' })).toBeVisible();

  // Leave the seed user without a stored device for the specs after this one.
  const removed = page.waitForResponse('**/api/push/unsubscribe');
  await page.getByRole('button', { name: 'Turn off' }).click();
  await removed;
});
