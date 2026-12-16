/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ClassoraApi } from '../../api-client';
import { NOTEPAD_MAX_CHARS } from '../../contracts';
import type { MessageKey } from '../../i18n';
import { Dialog } from '../Dialog';
import {
  CheckSquareIcon,
  ClockIcon,
  CollapseIcon,
  CopyIcon,
  ExpandIcon,
  FolderIcon,
  ListIcon,
  NotepadIcon,
  PlusIcon,
  TrashIcon,
} from '../icons';
import { useLocale } from '../LocaleProvider';
import { LoadingState } from '../states';
import { sessionBuffer } from './buffer';
import {
  createNotepadController,
  type NotepadController,
  type NotepadSnapshot,
  type SaveState,
} from './controller';

const FAB_KEY = 'classora-notepad-fab';
const FAB_SIZE = 56;
const MINI_WIDTH = 340;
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

const readFab = (): Point | null => {
  try {
    const p = JSON.parse(window.localStorage.getItem(FAB_KEY) ?? 'null') as Partial<Point> | null;
    return p !== null && typeof p.x === 'number' && typeof p.y === 'number'
      ? { x: p.x, y: p.y }
      : null;
  } catch {
    return null;
  }
};
const clampFab = (p: Point): Point => ({
  x: Math.min(Math.max(p.x, 8), Math.max(window.innerWidth - FAB_SIZE - 8, 8)),
  y: Math.min(Math.max(p.y, 8), Math.max(window.innerHeight - FAB_SIZE - 8, 8)),
});

/** The mini view opens right next to the button: above it when there is room, below it otherwise. */
function anchorFor(rect: DOMRect): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(MINI_WIDTH, vw - 16);
  const preferred = rect.left + rect.width / 2 > vw / 2 ? rect.right - width : rect.left;
  const left = Math.min(Math.max(preferred, 8), Math.max(vw - width - 8, 8));
  const above = rect.top - 18;
  const below = vh - rect.bottom - 18;
  return above >= below
    ? {
        left,
        top: 'auto',
        right: 'auto',
        bottom: vh - rect.top + 10,
        maxHeight: Math.max(240, Math.min(above, 520)),
      }
    : {
        left,
        top: rect.bottom + 10,
        right: 'auto',
        bottom: 'auto',
        maxHeight: Math.max(240, Math.min(below, 520)),
      };
}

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
  const fabButton = useRef<HTMLButtonElement>(null);
  const dragged = useRef(false);
  const controller = useRef<NotepadController | null>(null);
  const [snapshot, setSnapshot] = useState<NotepadSnapshot | null>(null);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<CSSProperties | undefined>(undefined);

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

  // restore where the button was left, and keep it on screen when the window changes size
  useEffect(() => {
    const saved = readFab();
    if (saved !== null) setFab(clampFab(saved));
    const resize = (): void => {
      setFab((p) => (p === null ? p : clampFab(p)));
      const rect = fabButton.current?.getBoundingClientRect();
      if (rect !== undefined) setAnchor(anchorFor(rect));
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  const show = (): void => {
    const rect = fabButton.current?.getBoundingClientRect();
    setAnchor(rect === undefined ? undefined : anchorFor(rect));
    setWide(false);
    setOpen(true);
    void controller.current?.load();
  };

  const dragFab = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const start = { x: event.clientX, y: event.clientY };
    dragged.current = false;
    let latest: Point | null = null;
    const move = (e: PointerEvent): void => {
      if (!dragged.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
      dragged.current = true;
      latest = clampFab({ x: e.clientX - FAB_SIZE / 2, y: e.clientY - FAB_SIZE / 2 });
      setFab(latest);
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (latest === null) return;
      try {
        window.localStorage.setItem(FAB_KEY, JSON.stringify(latest));
      } catch {
        /* preference only */
      }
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
        ref={fabButton}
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
          variant={wide ? 'panel' : 'mini'}
          className="cl-notepad"
          title={t('notepad.title')}
          closeLabel={t('shell.close')}
          onClose={() => setOpen(false)}
          closeOnBackdrop
          style={wide ? undefined : anchor}
          actions={
            <button
              type="button"
              className="cl-iconbtn"
              aria-label={wide ? L('Back to mini view', 'အသေးပြန်ကြည့်ရန်') : L('Expand', 'ချဲ့ကြည့်ရန်')}
              aria-pressed={wide}
              onClick={() => setWide(!wide)}
            >
              {wide ? <CollapseIcon size={20} /> : <ExpandIcon size={20} />}
            </button>
          }
        >
          <div className="cl-notepad__content">
            <p className="cl-muted">{t('notepad.private')}</p>
            {!snap.ready ? (
              snap.loadError === null ? (
                <LoadingState compact />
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
                      <FolderIcon size={16} />
                      <span>{i === 0 ? L('General', 'အထွေထွေ') : f.name}</span>
                    </button>
                  ))}
                  {draft === null ? (
                    <button type="button" onClick={() => setDraft('')}>
                      <PlusIcon size={16} />
                      <span>{L('Folder', 'ဖိုဒါ')}</span>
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
                  <button type="button" onClick={() => write(`${body}\n[ ] `)}>
                    <CheckSquareIcon size={16} />
                    <span>{L('Task', 'လုပ်ရန်')}</span>
                  </button>
                  <button type="button" onClick={() => write(`${body}\n- `)}>
                    <ListIcon size={16} />
                    <span>{L('List', 'စာရင်း')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => write(`${body}\n${new Date().toLocaleString()}\n`)}
                  >
                    <ClockIcon size={16} />
                    <span>{L('Time', 'အချိန်')}</span>
                  </button>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(body)}>
                    <CopyIcon size={16} />
                    <span>{L('Copy', 'ကူးရန်')}</span>
                  </button>
                  {index > 0 ? (
                    <button type="button" onClick={removeFolder}>
                      <TrashIcon size={16} />
                      <span>{L('Remove folder', 'ဖိုဒါဖျက်ရန်')}</span>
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
