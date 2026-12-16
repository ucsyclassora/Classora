import { describe, expect, it } from 'vitest';
import type { ClassoraApi } from '../../api-client';
import { clearNotepadBuffers, sessionBuffer } from './buffer';
import { createNotepadController } from './controller';

function memoryStore(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  };
}

function server(initial = { content: '', version: 0 }) {
  const state = { ...initial };
  const saves: string[] = [];
  const view = () => ({
    ok: true as const,
    nextCursor: null,
    data: { content: state.content, version: state.version, updatedAt: null },
  });
  const api: Pick<ClassoraApi, 'notepad' | 'saveNotepad'> = {
    notepad: () => Promise.resolve(view()),
    saveNotepad: (body) => {
      if (body.expectedVersion !== state.version) {
        return Promise.resolve({
          ok: false as const,
          error: {
            status: 409,
            code: 'NOTEPAD_VERSION_CONFLICT',
            messageKey: 'error.notepadConflict' as const,
            requestId: null,
            retryAfterSeconds: null,
          },
        });
      }
      saves.push(body.content);
      state.content = body.content;
      state.version += 1;
      return Promise.resolve(view());
    },
  };
  return { api, state, saves };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('notepad autosave', () => {
  it('saves once after typing pauses', async () => {
    const s = server();
    const c = createNotepadController({
      api: s.api,
      buffer: sessionBuffer('u', memoryStore()),
      delayMs: 800,
    });
    await c.load();
    c.edit('a');
    c.edit('ab');
    expect(s.saves).toHaveLength(0);
    await wait(950);
    expect(s.saves).toEqual(['ab']);
    expect(c.getSnapshot().state).toBe('saved');
    c.dispose();
  });
  it('never overwrites a newer server copy without the user choosing', async () => {
    const s = server({ content: 'base', version: 1 });
    const c = createNotepadController({
      api: s.api,
      buffer: sessionBuffer('u', memoryStore()),
      delayMs: 800,
    });
    await c.load();
    s.state.content = 'other device';
    s.state.version = 2;
    c.edit('mine');
    await wait(950);
    expect(c.getSnapshot().state).toBe('conflict');
    expect(c.getSnapshot().content).toBe('mine');
    expect(s.state.content).toBe('other device');
    await c.keepMine();
    expect(s.state.content).toBe('mine');
    c.dispose();
  });
  it('restores unsaved text from the buffer after a reload', async () => {
    const store = memoryStore();
    sessionBuffer('u', store).write({ content: 'draft', baseVersion: 0 });
    const s = server();
    const c = createNotepadController({
      api: s.api,
      buffer: sessionBuffer('u', store),
      delayMs: 800,
    });
    await c.load();
    expect(c.getSnapshot().content).toBe('draft');
    expect(c.getSnapshot().state).toBe('unsaved');
    c.dispose();
  });
  it('clears other accounts’ buffers but keeps the signed-in one', () => {
    const store = memoryStore();
    sessionBuffer('a', store).write({ content: '1', baseVersion: 0 });
    sessionBuffer('b', store).write({ content: '2', baseVersion: 0 });
    clearNotepadBuffers('b', store);
    expect(sessionBuffer('a', store).read()).toBeNull();
    expect(sessionBuffer('b', store).read()).toEqual({ content: '2', baseVersion: 0 });
    clearNotepadBuffers(undefined, store);
    expect(store.length).toBe(0);
  });
});
