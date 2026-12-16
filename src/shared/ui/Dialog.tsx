/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { CloseIcon } from './icons';

/**
 * Modal built on the native <dialog> element: the browser traps focus and keeps the rest of the page inert.
 * Esc calls `onClose`; focus returns to whatever opened it. Labels are passed in (no locale context needed).
 */
export function Dialog(props: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** `mini` is a small card anchored by `style`; `panel` is a full-height side panel. */
  variant?: 'modal' | 'sheet' | 'drawer' | 'mini' | 'panel';
  className?: string;
  style?: CSSProperties | undefined;
  /** Extra header controls placed before the close button. */
  actions?: ReactNode;
  onHeaderPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  /** Close when the dimmed area outside the dialog is clicked. */
  closeOnBackdrop?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef(props.onClose);
  close.current = props.onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      opener?.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`cl-dialog cl-dialog--${props.variant ?? 'modal'}${props.className === undefined ? '' : ` ${props.className}`}`}
      style={props.style}
      aria-labelledby={titleId}
      onPointerDown={(e) => {
        // a press on the ::backdrop is reported with the <dialog> itself as the target
        if (props.closeOnBackdrop === true && e.target === e.currentTarget) close.current();
      }}
      onCancel={(e) => {
        e.preventDefault();
        close.current();
      }}
      onKeyDown={(e) => {
        // Browsers may close a dialog on a repeated Esc even after preventDefault; handle the key ourselves.
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close.current();
        }
      }}
    >
      <header className="cl-dialog__head" onPointerDown={props.onHeaderPointerDown}>
        <h2 id={titleId} className="cl-dialog__title">
          {props.title}
        </h2>
        {props.actions}
        <button
          type="button"
          className="cl-iconbtn"
          aria-label={props.closeLabel}
          onClick={() => close.current()}
        >
          <CloseIcon />
        </button>
      </header>
      <div className="cl-dialog__body">{props.children}</div>
    </dialog>
  );
}

export function ConfirmDialog(props: {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  closeLabel: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog title={props.title} closeLabel={props.closeLabel} onClose={props.onCancel}>
      <p>{props.body}</p>
      {props.error === undefined || props.error === null ? null : (
        <p role="alert" className="cl-error">
          {props.error}
        </p>
      )}
      <div className="cl-actions">
        <button type="button" className="cl-btn cl-btn--ghost" onClick={props.onCancel} autoFocus>
          {props.cancelLabel}
        </button>
        <button
          type="button"
          className="cl-btn cl-btn--danger"
          disabled={props.busy === true}
          onClick={props.onConfirm}
        >
          {props.confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
