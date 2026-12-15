import { ok, type PageQuery } from '@/shared/contracts';
import type { NoteRecord, NoteRepository } from '../ports';

/** TEST ONLY. Keyset order: (createdAt desc, id desc). Clones in and out. */
export function createInMemoryNoteRepository(): NoteRepository {
  const rows = new Map<string, NoteRecord>();
  return {
    insert(r) {
      rows.set(r.note.id, structuredClone(r));
      return Promise.resolve();
    },
    findById(id) {
      const r = rows.get(id);
      return Promise.resolve(r === undefined ? null : structuredClone(r));
    },
    update(r) {
      rows.set(r.note.id, structuredClone(r));
      return Promise.resolve();
    },
    list(filter, page: PageQuery) {
      const items = [...rows.values()]
        .filter((r) => r.deletedAt === null && r.note.academicYearId === filter.academicYearId)
        .filter((r) => filter.subjectId === undefined || r.note.subjectId === filter.subjectId)
        .filter((r) => {
          if (filter.scope.kind === 'mine') return r.note.ownerId === filter.scope.ownerId;
          if (filter.scope.kind === 'shared')
            return (
              r.note.visibility === 'shared' && r.note.sharedWith.includes(filter.scope.recipientId)
            );
          return r.note.visibility === 'class';
        })
        .sort((a, b) =>
          a.createdAt === b.createdAt
            ? a.note.id < b.note.id
              ? 1
              : -1
            : a.createdAt < b.createdAt
              ? 1
              : -1,
        );
      const start = page.cursor === undefined ? 0 : Number.parseInt(page.cursor, 10);
      const slice = items.slice(start, start + page.limit);
      const nextCursor = start + page.limit < items.length ? String(start + page.limit) : null;
      return Promise.resolve(ok({ items: slice.map((r) => structuredClone(r)), nextCursor }));
    },
  };
}
