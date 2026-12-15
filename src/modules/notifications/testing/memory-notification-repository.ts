/** Deterministic in-memory `NotificationRepository` for tests. NOT persistence. */
import type { UserId } from '@/shared/contracts';
import type { NotificationRecord, NotificationRepository } from '../ports';
import type { Preference } from '../schemas';

const newestFirst = (a: NotificationRecord, b: NotificationRecord) =>
  Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id);

export function createMemoryNotificationRepository() {
  const rows: NotificationRecord[] = [];
  const preferences = new Map<string, Preference>();
  const mine = (user: UserId) => rows.filter((r) => r.recipientId === user);

  const repo: NotificationRepository & { dump(): readonly NotificationRecord[] } = {
    dump: () => rows,
    insertIfAbsent(record) {
      const exists = rows.some(
        (r) => r.recipientId === record.recipientId && r.dedupeKey === record.dedupeKey,
      );
      if (!exists) rows.push({ ...record });
      return Promise.resolve(!exists);
    },
    list: (user, { before, limit }) =>
      Promise.resolve(
        mine(user)
          .sort(newestFirst)
          .filter(
            (r) =>
              before === null ||
              Date.parse(r.createdAt) < Date.parse(before.createdAt) ||
              (r.createdAt === before.createdAt && r.id.localeCompare(before.id) < 0),
          )
          .slice(0, limit)
          .map((r) => ({ ...r })),
      ),
    countUnread: (user) => Promise.resolve(mine(user).filter((r) => r.readAt === null).length),
    markRead(user, ids, at) {
      const targets = mine(user).filter((r) => r.readAt === null && ids.includes(r.id));
      targets.forEach((r) => (r.readAt = at));
      return Promise.resolve(targets.length);
    },
    markAllRead(user, at) {
      const targets = mine(user).filter((r) => r.readAt === null);
      targets.forEach((r) => (r.readAt = at));
      return Promise.resolve(targets.length);
    },
    getPreferences: (user) =>
      Promise.resolve(
        [...preferences.entries()].filter(([k]) => k.startsWith(`${user}:`)).map(([, v]) => v),
      ),
    upsertPreferences(user, items) {
      for (const p of items) preferences.set(`${user}:${p.category}:${p.channel}`, { ...p });
      return Promise.resolve();
    },
  };
  return repo;
}
