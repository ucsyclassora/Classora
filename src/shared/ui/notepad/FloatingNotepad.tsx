/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { ClassoraApi } from '../../api-client';
import { NOTEPAD_MAX_CHARS } from '../../contracts';
import type { MessageKey } from '../../i18n';
import { Dialog } from '../Dialog';
import { MinusIcon, NotepadIcon, PlusIcon } from '../icons';
import { useLocale } from '../LocaleProvider';
import { sessionBuffer } from './buffer';
import {
  createNotepadController,
  type NotepadController,
  type NotepadSnapshot,
  type SaveState,
} from './controller';

const POSITION_KEY = 'classora-notepad-position';
type Point = { x: number; y: number };

// Folders live inside the single saved text, so the server needs no change.
type Folder = { name: string; body: string };
const parse = (text: string): Folder[] => {
  const parts = text.split(/\n@@folder:(.*)\n/);
  const folders = [{ name: '', body: parts[0] ?? '' }];
  for (let i = 1; i < parts.length; i += 2)
    folders.push({ name: parts[i] ?? '', body: parts[i + 1] ?? '' });
  return folders;
};
const serialize = (folders: Folder[]): string =>
  folders.map((f, i) => (i === 0 ? f.body : `\n@@folder:${f.name}\n${f.body}`)).join('');

const STATE_KEYS: Readonly<Record<SaveState, MessageKey>> = {
  saved: 'notepad.saved',
  unsaved: 'notepad.unsaved',
  saving: 'notepad.saving',
  offline: 'notepad.offline',
  error: 'notepad.saveError',
  conflict: 'notepad.conflictTitle',
};

const readPosition = (): Point | null => {
  try {
    const p = JSON.parse(
      window.localStorage.getItem(POSITION_KEY) ?? 'null',
    ) as Partial<Point> | null;
    return p !== null && typeof p.x === 'number' && typeof p.y === 'number'
      ? { x: p.x, y: p.y }
      : null;
  } catch {
    return null;
  }
};
const clamp = (p: Point): Point => ({
  x: Math.min(Math.max(p.x, 0), Math.max(window.innerWidth - 320, 0)),
  y: Math.min(Math.max(p.y, 0), Math.max(window.innerHeight - 120, 0)),
});
const isDesktop = (): boolean => window.matchMedia('(min-width: 1024px)').matches;

/** Mounted once by the authenticated layout; keeps autosaving while the panel is closed. */
export function FloatingNotepad(props: {
  userId: string;
  api: Pick<ClassoraApi, 'notepad' | 'saveNotepad'>;
  delayMs?: number;
}) {
  const { api, userId, delayMs } = props;
  const { t, locale } = useLocale();
  const L = (en: string, my: string): string => (locale === 'my' ? my : en);
  const [wide, setWide] = useState(false);
  const [active, setActive] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [fab, setFab] = useState<Point | null>(null);
  const dragged = useRef(false);
  const controller = useRef<NotepadController | null>(null);
  const [snapshot, setSnapshot] = useState<NotepadSnapshot | null>(null);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [position, setPosition] = useState<Point | null>(null);

  useEffect(() => {
    const buffer = sessionBuffer(userId);
    const next = createNotepadController({
      api,
      buffer,
      ...(delayMs === undefined ? {} : { delayMs }),
    });
    controller.current = next;
    setSnapshot(next.getSnapshot());
    const unsubscribe = next.subscribe(() => setSnapshot(next.getSnapshot()));
    if (buffer.read() !== null) void next.load(); // unsaved text from before a reload
    const online = (): void => next.reconnect();
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('online', online);
      unsubscribe();
      next.dispose();
      controller.current = null;
    };
  }, [api, userId, delayMs]);

  const show = (): void => {
    const saved = readPosition();
    setPosition(saved !== null && isDesktop() ? clamp(saved) : null);
    setOpen(true);
    void controller.current?.load();
  };

  const drag = (event: ReactPointerEvent<HTMLElement>): void => {
    if ((event.target as HTMLElement).closest('button') !== null) return;
    const dialog = event.currentTarget.closest('dialog');
    if (dialog === null) return;
    const rect = dialog.getBoundingClientRect();
    const offset = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    let latest: Point | null = null;
    const move = (e: PointerEvent): void => {
      latest = clamp({ x: e.clientX - offset.x, y: e.clientY - offset.y });
      setPosition(latest);
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (latest === null) return;
      try {
        window.localStorage.setItem(POSITION_KEY, JSON.stringify(latest));
      } catch {
        /* preference only */
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const dragFab = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const start = { x: event.clientX, y: event.clientY };
    dragged.current = false;
    const move = (e: PointerEvent): void => {
      if (!dragged.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
      dragged.current = true;
      setFab({
        x: Math.min(Math.max(e.clientX - 28, 8), window.innerWidth - 64),
        y: Math.min(Math.max(e.clientY - 28, 8), window.innerHeight - 64),
      });
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const snap = snapshot;
  const folders = parse(snap?.content ?? '');
  const index = Math.min(active, folders.length - 1);
  const body = folders[index]?.body ?? '';
  const write = (next: string): void => {
    const text = serialize(folders.map((f, i) => (i === index ? { ...f, body: next } : f)));
    if (text.length <= NOTEPAD_MAX_CHARS) controller.current?.edit(text);
  };
  const addFolder = (): void => {
    const name = draft?.trim();
    setDraft(null);
    if (!name) return;
    const text = serialize([...folders, { name, body: '' }]);
    if (text.length > NOTEPAD_MAX_CHARS) return;
    controller.current?.edit(text);
    setActive(folders.length);
  };
  const removeFolder = (): void => {
    // the text moves to the first folder, so nothing is lost
    const rest = folders.filter((_, i) => i !== index);
    if (rest[0]) rest[0] = { ...rest[0], body: [rest[0].body, body].filter(Boolean).join('\n') };
    controller.current?.edit(serialize(rest));
    setActive(0);
  };
  return (
    <>
      <button
        type="button"
        className="cl-fab"
        aria-label={t('notepad.open')}
        aria-haspopup="dialog"
        onPointerDown={dragFab}
        onClick={() => {
          if (!dragged.current) show();
          dragged.current = false;
        }}
        style={
          fab === null ? undefined : { left: fab.x, top: fab.y, right: 'auto', bottom: 'auto' }
        }
      >
        <NotepadIcon size={26} />
      </button>
      {open && snap !== null ? (
        <Dialog
          variant="sheet"
          className={wide ? 'cl-notepad cl-notepad--wide' : 'cl-notepad'}
          title={t('notepad.title')}
          closeLabel={t('shell.close')}
          onClose={() => setOpen(false)}
          onHeaderPointerDown={drag}
          style={
            position === null || wide
              ? undefined
              : { left: position.x, top: position.y, right: 'auto', bottom: 'auto' }
          }
          actions={
            <>
              <button
                type="button"
                className="cl-iconbtn"
                aria-label={L('Panel view', 'ဘောင်ကြီးကြည့်ရန်')}
                aria-pressed={wide}
                onClick={() => setWide(!wide)}
              >
                ⤢
              </button>
              <button
                type="button"
                className="cl-iconbtn"
                aria-label={t(collapsed ? 'notepad.expand' : 'notepad.minimize')}
                aria-expanded={!collapsed}
                onClick={() => setCollapsed(!collapsed)}
              >
                {collapsed ? <PlusIcon /> : <MinusIcon />}
              </button>
            </>
          }
        >
          <div hidden={collapsed} className="cl-notepad__content">
            <p className="cl-muted">{t('notepad.private')}</p>
            {!snap.ready ? (
              snap.loadError === null ? (
                <p role="status">{t('state.loading')}</p>
              ) : (
                <div role="alert">
                  <p className="cl-error">{t(snap.loadError)}</p>
                  <button
                    type="button"
                    className="cl-btn cl-btn--ghost"
                    onClick={() => void controller.current?.load()}
                  >
                    {t('state.retry')}
                  </button>
                </div>
              )
            ) : (
              <>
                <div className="cl-folders">
                  {folders.map((f, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-pressed={i === index}
                      onClick={() => setActive(i)}
                    >
                      📁 {i === 0 ? L('General', 'အထွေထွေ') : f.name}
                    </button>
                  ))}
                  {draft === null ? (
                    <button type="button" onClick={() => setDraft('')}>
                      ＋ {L('Folder', 'ဖိုဒါ')}
                    </button>
                  ) : (
                    <input
                      autoFocus
                      maxLength={30}
                      value={draft}
                      aria-label={L('Folder name', 'ဖိုဒါအမည်')}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addFolder()}
                      onBlur={addFolder}
                    />
                  )}
                </div>
                <div className="cl-folders">
                  <button type="button" onClick={() => write(`${body}\n☐ `)}>
                    ☐ {L('Task', 'လုပ်ရန်')}
                  </button>
                  <button type="button" onClick={() => write(`${body}\n• `)}>
                    • {L('List', 'စာရင်း')}
                  </button>
                  <button
                    type="button"
                    onClick={() => write(`${body}\n${new Date().toLocaleString()}\n`)}
                  >
                    🕒 {L('Time', 'အချိန်')}
                  </button>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(body)}>
                    ⧉ {L('Copy', 'ကူးရန်')}
                  </button>
                  {index > 0 ? (
                    <button type="button" onClick={removeFolder}>
                      🗑 {L('Remove folder', 'ဖိုဒါဖျက်ရန်')}
                    </button>
                  ) : null}
                </div>
                <textarea
                  className="cl-input cl-notepad__text"
                  aria-label={t('notepad.label')}
                  value={body}
                  maxLength={NOTEPAD_MAX_CHARS - (snap.content.length - body.length)}
                  autoFocus
                  onChange={(e) => write(e.target.value)}
                />
                <div className="cl-notepad__status">
                  <span role="status" data-state={snap.state}>
                    {t(STATE_KEYS[snap.state])}
                  </span>
                  <span className="cl-muted">
                    {t('notepad.count', { count: snap.content.length, max: NOTEPAD_MAX_CHARS })}
                  </span>
                </div>
                {snap.errorKey === null ? null : (
                  <p className="cl-error" role="alert">
                    {t(snap.errorKey)}
                  </p>
                )}
                {snap.theirs === null ? null : (
                  <section className="cl-card" aria-label={t('notepad.conflictTitle')}>
                    <label className="cl-field">
                      <span>{t('notepad.theirs')}</span>
                      <textarea
                        className="cl-input"
                        readOnly
                        rows={4}
                        value={snap.theirs.content}
                      />
                    </label>
                    <div className="cl-actions">
                      <button
                        type="button"
                        className="cl-btn"
                        onClick={() => void controller.current?.keepMine()}
                      >
                        {t('notepad.keepMine')}
                      </button>
                      <button
                        type="button"
                        className="cl-btn cl-btn--ghost"
                        onClick={() => controller.current?.takeTheirs()}
                      >
                        {t('notepad.takeTheirs')}
                      </button>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
