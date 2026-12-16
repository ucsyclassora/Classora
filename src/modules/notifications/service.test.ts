import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TYPES, type Result } from '@/shared/contracts';
import { createNotificationWorld } from './testing/world';

const code = (r: Result<unknown>): string => (r.ok ? 'OK' : r.error.code);
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected success, got ${r.error.code}`);
  return r.value;
};
const base = { entityType: null, entityId: null, payload: {} };

describe('notify', () => {
  it('stores one row per recipient and dedupe key', async () => {
    const w = createNotificationWorld();
    const member = w.member();
    const input = { ...base, recipientId: member.userId, type: 'event.created' as const };
    expect(await w.notifications.notify({ ...input, dedupeKey: 'a' })).toBe('created');
    expect(await w.notifications.notify({ ...input, dedupeKey: 'a' })).toBe('duplicate');
    expect(value(await w.notifications.unreadCount(member))).toEqual({ count: 1 });
  });

  it('skips unapproved recipients and disabled categories', async () => {
    const w = createNotificationWorld();
    const pending = w.member({ accountStatus: 'pending' });
    const member = w.member();
    value(
      await w.notifications.putPreferences(member, [
        { category: 'event.created', channel: 'in_app', enabled: false },
      ]),
    );
    for (const recipient of [pending, member]) {
      const outcome = await w.notifications.notify({
        ...base,
        recipientId: recipient.userId,
        type: 'event.created',
        dedupeKey: 'a',
      });
      expect(outcome).toBe('skipped');
    }
  });

  it('refuses payload fields outside the allow-list', async () => {
    const w = createNotificationWorld();
    const member = w.member();
    let refused = false;
    await w.notifications
      .notify({
        ...base,
        recipientId: member.userId,
        type: 'message.new',
        payload: { body: 'secret' },
        dedupeKey: 'a',
      })
      .catch(() => (refused = true));
    expect(refused).toBe(true);
    expect(w.repo.dump()).toHaveLength(0);
  });
});

describe('reading', () => {
  async function seeded() {
    const w = createNotificationWorld();
    const member = w.member();
    for (const key of ['a', 'b', 'c', 'd', 'e']) {
      await w.notifications.notify({
        ...base,
        recipientId: member.userId,
        type: 'event.created',
        dedupeKey: key,
      });
    }
    return { w, member };
  }

  it('pages newest first without repeats', async () => {
    const { w, member } = await seeded();
    const first = value(await w.notifications.list(member, { limit: 3 }));
    const second = value(
      await w.notifications.list(member, { limit: 3, cursor: first.nextCursor ?? '' }),
    );
    expect(first.items).toHaveLength(3);
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((n) => n.id)).size).toBe(5);
    expect(code(await w.notifications.list(member, { limit: 3, cursor: '!!' }))).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('never exposes or changes another account, including for the owner role', async () => {
    const { w, member } = await seeded();
    const owner = w.member({ role: 'owner' });
    const ids = value(await w.notifications.list(member, { limit: 10 })).items.map((n) => n.id);
    expect(value(await w.notifications.list(owner, { limit: 10 })).items).toEqual([]);
    expect(value(await w.notifications.markRead(owner, { ids }))).toEqual({ updated: 0 });
    expect(value(await w.notifications.markRead(member, { all: true }))).toEqual({ updated: 5 });
  });

  it('defaults every category on and rejects other channels', async () => {
    const w = createNotificationWorld();
    const member = w.member();
    const preferences = value(await w.notifications.getPreferences(member));
    expect(preferences).toHaveLength(NOTIFICATION_TYPES.length);
    expect(preferences.every((p) => p.enabled)).toBe(true);
    for (const channel of ['email', 'push'] as const) {
      const result = await w.notifications.putPreferences(member, [
        { category: 'announcement', channel, enabled: true },
      ]);
      expect(code(result)).toBe('VALIDATION_FAILED');
    }
  });
});

describe('announcements', () => {
  const input = { title: 'Holiday', body: 'No class on Friday.' };

  it('needs notifications.broadcast, notifies members but not the sender, and audits', async () => {
    const w = createNotificationWorld();
    const sender = w.member({ role: 'admin', permissions: ['notifications.broadcast'] });
    const member = w.member();
    w.member();
    expect(code(await w.notifications.announce(member, input, null))).toBe('FORBIDDEN');
    expect(value(await w.notifications.announce(sender, input, null)).recipients).toBe(2);
    expect(value(await w.notifications.unreadCount(sender))).toEqual({ count: 0 });
    expect(w.audit.events.map((a) => a.event.action)).toEqual(['announcement.sent']);
    expect(JSON.stringify(w.audit.events).includes(input.body)).toBe(false);
  });

  it('replays a repeated key and rejects the key with a different body', async () => {
    const w = createNotificationWorld();
    const sender = w.member({ role: 'admin', permissions: ['notifications.broadcast'] });
    w.member();
    const first = value(await w.notifications.announce(sender, input, 'key-12345678'));
    const again = value(await w.notifications.announce(sender, input, 'key-12345678'));
    expect(again).toMatchObject({ announcementId: first.announcementId, replayed: true });
    expect(w.repo.dump()).toHaveLength(1);
    expect(
      code(await w.notifications.announce(sender, { ...input, body: 'Other' }, 'key-12345678')),
    ).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('enforces the stored payload size in bytes, which Burmese text reaches sooner', async () => {
    const w = createNotificationWorld();
    const sender = w.member({ role: 'admin', permissions: ['notifications.broadcast'] });
    const english = await w.notifications.announce(
      sender,
      { title: 't', body: 'a'.repeat(1000) },
      null,
    );
    const burmese = await w.notifications.announce(
      sender,
      { title: 't', body: 'က'.repeat(700) },
      null,
    );
    expect(code(english)).toBe('OK');
    expect(code(burmese)).toBe('VALIDATION_FAILED');
  });

  it('is blocked once the year is archived', async () => {
    const w = createNotificationWorld();
    const sender = w.member({ role: 'admin', permissions: ['notifications.broadcast'] });
    w.archive();
    expect(code(await w.notifications.announce(sender, input, null))).toBe('PRECONDITION_FAILED');
  });
});
