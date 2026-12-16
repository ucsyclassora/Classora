/** Pure chat rules shared by server and UI. Must stay free of server-only imports. */
import type { Message } from '@/shared/contracts';

/** D-017: the sender may edit for 15 minutes. */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const DEFAULT_MESSAGE_PAGE = 30;

export const isWithinEditWindow = (createdAt: string, now: Date): boolean =>
  now.getTime() - Date.parse(createdAt) <= EDIT_WINDOW_MS;

/** Keyset order used everywhere: (createdAt, id) ascending. */
export function compareKeys(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
): number {
  const t = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (t !== 0) return t;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface MessageWindow {
  items: Message[];
  nextBefore: string | null;
}

function union(a: readonly Message[], b: readonly Message[]): Message[] {
  const byId = new Map<string, Message>();
  for (const m of a) byId.set(m.id, m);
  for (const m of b) byId.set(m.id, m); // later argument wins (fresher copy)
  return [...byId.values()].sort(compareKeys);
}

/**
 * Merge a freshly fetched "latest page" into the visible window (after a Realtime signal, reconnect or
 * poll). If the page does not overlap the window and more history exists, messages were missed in
 * between: the window is replaced so no silent hole is ever displayed.
 */
export function mergeLatest(current: MessageWindow, latest: MessageWindow): MessageWindow {
  if (current.items.length === 0) return latest;
  const known = new Set<string>(current.items.map((m) => m.id));
  const overlaps = latest.items.some((m) => known.has(m.id));
  if (!overlaps && latest.nextBefore !== null) return latest;
  return { items: union(current.items, latest.items), nextBefore: current.nextBefore };
}

export function mergeOlder(current: MessageWindow, older: MessageWindow): MessageWindow {
  return { items: union(older.items, current.items), nextBefore: older.nextBefore };
}

export function replaceMessage(current: MessageWindow, next: Message): MessageWindow {
  return { ...current, items: union(current.items, [next]) };
}
