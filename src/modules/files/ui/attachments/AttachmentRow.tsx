/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { downloadHref } from '@/shared/ui/download';
import { PaperclipIcon } from '@/shared/ui/icons';

export function AttachmentRow(props: {
  fileId: string;
  name: string;
  /** Draft rows have nothing to download yet. */
  downloadLabel: string | null;
  removeLabel: string;
  removeText: string;
  onRemove?: (() => void) | undefined;
  busy?: boolean;
}) {
  return (
    <li>
      {props.downloadLabel === null ? (
        <span className="cl-attach__name">
          <PaperclipIcon size={18} />
          {props.name}
        </span>
      ) : (
        <a
          className="cl-attach__link"
          href={downloadHref(props.fileId)}
          download
          aria-label={props.downloadLabel}
        >
          <PaperclipIcon size={18} />
          <span>{props.name}</span>
        </a>
      )}
      {props.onRemove === undefined ? null : (
        <button
          type="button"
          className="cl-btn cl-btn--ghost"
          aria-label={props.removeLabel}
          disabled={props.busy === true}
          onClick={props.onRemove}
        >
          {props.removeText}
        </button>
      )}
    </li>
  );
}
