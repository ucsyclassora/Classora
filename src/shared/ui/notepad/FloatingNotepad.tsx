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
  const { t } = useLocale();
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
    if (!isDesktop() || (event.target as HTMLElement).closest('button') !== null) return;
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

  const snap = snapshot;
  return (
    <>
      <button
        type="button"
        className="cl-fab"
        aria-label={t('notepad.open')}
        aria-haspopup="dialog"
        onClick={show}
      >
        <NotepadIcon size={26} />
      </button>
      {open && snap !== null ? (
        <Dialog
          variant="sheet"
          className="cl-notepad"
          title={t('notepad.title')}
          closeLabel={t('shell.close')}
          onClose={() => setOpen(false)}
          onHeaderPointerDown={drag}
          style={
            position === null
              ? undefined
              : { left: position.x, top: position.y, right: 'auto', bottom: 'auto' }
          }
          actions={
            <button
              type="button"
              className="cl-iconbtn"
              aria-label={t(collapsed ? 'notepad.expand' : 'notepad.minimize')}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? <PlusIcon /> : <MinusIcon />}
            </button>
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
                <textarea
                  className="cl-input cl-notepad__text"
                  aria-label={t('notepad.label')}
                  value={snap.content}
                  maxLength={NOTEPAD_MAX_CHARS}
                  autoFocus
                  onChange={(e) => controller.current?.edit(e.target.value)}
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
