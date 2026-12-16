import { expect, test, type Page } from '@playwright/test';

/**
 * Screens that render entirely in the browser, driven with a mocked `/api/v1`. Server-rendered screens (lessons,
 * assignments, notes, chat, notifications) need a real session and database and are not covered here.
 */
const u = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
const now = '2026-12-13T09:00:00.000Z';

async function mockApi(page: Page, role: 'admin' | 'member' = 'admin') {
  const writes: { method: string; path: string; body: unknown; key: string | undefined }[] = [];
  const pad = { content: '', version: 0, updatedAt: null as string | null };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    const json = (data: unknown) =>
      route.fulfill({ json: { ok: true, data, meta: { nextCursor: null } } });
    if (method !== 'GET')
      writes.push({
        method,
        path,
        body: request.postDataJSON(),
        key: request.headers()['idempotency-key'],
      });
    if (path === '/me') {
      const permissions = role === 'admin' ? ['announcements.manage'] : [];
      return json({
        profile: {
          id: u(9),
          displayName: 'Aye Aye',
          avatarUrl: null,
          role,
          accountStatus: 'approved',
          preferredLocale: 'en',
          themePreference: 'light',
          createdAt: now,
          approvedAt: now,
        },
        role,
        accountStatus: 'approved',
        permissions,
      });
    }
    if (path === '/notifications/unread-count') return json({ count: 0 });
    if (path === '/feed')
      return json([
        {
          kind: 'schedule',
          id: u(31),
          title: 'Physics lecture',
          summary: 'Chapter 4',
          occursAt: now,
          endsAt: null,
          subjectId: null,
          location: null,
          detailIncluded: false,
          tags: [
            { key: 'schedule.today', label: 'feed.tag.today', labelIsI18nKey: true, tone: 'info' },
          ],
        },
      ]);
    if (path.startsWith('/feed/'))
      return json({ kind: 'schedule', id: u(31), body: 'Full body', attachments: [] });
    if (path === '/announcements') return json(method === 'GET' ? [] : {});
    if (path === '/me/notepad') {
      if (method === 'PUT')
        Object.assign(pad, {
          content: (request.postDataJSON() as { content: string }).content,
          version: pad.version + 1,
          updatedAt: now,
        });
      return json(pad);
    }
    return route.fulfill({
      status: 404,
      json: { ok: false, error: { code: 'NOT_FOUND', message: 'x' } },
    });
  });
  return { writes, pad };
}

test('home feed expands an item and an admin can publish an announcement', async ({ page }) => {
  const { writes } = await mockApi(page);
  await page.goto('/');
  const item = page.getByRole('button', { name: /Physics lecture/ });
  await item.click();
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Full body')).toBeVisible();
  await page.getByRole('button', { name: 'New announcement' }).click();
  const dialog = page.getByRole('dialog', { name: 'New announcement' });
  await dialog.getByLabel('Title').fill('Holiday');
  await dialog.getByLabel('Message').fill('No class on Friday');
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect.poll(() => writes.find((w) => w.path === '/announcements')?.key).toBeTruthy();
});

test('a member gets no announcement composer', async ({ page }) => {
  await mockApi(page, 'member');
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Physics lecture/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New announcement' })).toHaveCount(0);
});

test('the notepad autosaves and Escape returns focus', async ({ page }) => {
  const { pad } = await mockApi(page);
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Open notepad' });
  await open.click();
  await page.getByLabel('Private notes').fill('milk');
  await expect.poll(() => pad.content).toBe('milk');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(open).toBeFocused();
});

test('/about is public and shows the developer contacts', async ({ page }) => {
  await page.goto('/about');
  const telegram = page.getByRole('link', { name: /Telegram/ });
  await expect(telegram).toHaveAttribute('href', 'https://t.me/aung_myat_minn');
  await expect(telegram).toHaveAttribute('rel', /noopener/);
  await expect(page.getByRole('link', { name: /Gmail/ })).toHaveAttribute(
    'href',
    'mailto:aungmyatminnx@gmail.com',
  );
});

test('the home page has no sideways scroll at 320px', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Physics lecture/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
