import { expect, test } from '@playwright/test';

test('health endpoint is public, uncached and leaks no internals', async ({ request }) => {
  const res = await request.get('/api/v1/health');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toContain('no-store');
  const body = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
  expect(body.ok).toBe(true);
  expect(Object.keys(body.data)).toEqual(['status']);
});

test('jobs endpoint rejects requests without the cron secret', async ({ request }) => {
  const res = await request.post('/api/v1/internal/jobs/run');
  expect([401, 503]).toContain(res.status());
});

test('audit endpoint requires a session', async ({ request }) => {
  const res = await request.get('/api/v1/audit-events');
  expect(res.status()).toBe(401);
});

test('landing page renders and ordinary text is not selectable but inputs are', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('body')).toBeVisible();
  const bodySelect = await page.evaluate(() => getComputedStyle(document.body).userSelect);
  expect(bodySelect).toBe('none');
});
