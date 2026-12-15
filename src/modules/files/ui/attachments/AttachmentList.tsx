/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { classoraApi } from '@/shared/api-client';
import type { AttachmentTargetType, AttachmentView } from '@/shared/contracts';
import { createTranslator, type MessageKey } from '@/shared/i18n';
import { useLocale } from '@/shared/ui';
import { AttachmentRow } from './AttachmentRow';
import type { AttachmentGateway } from './types';

export interface AttachmentTargetRef {
  readonly targetType: AttachmentTargetType;
  readonly targetId: string;
}

type Load =
  | { s: 'loading' }
  | { s: 'error'; key: MessageKey }
  | { s: 'ready'; items: readonly AttachmentView[] };

/** Loads one target's attachments; `detach` removes and reloads. */
export function useAttachments(
  target: AttachmentTargetRef,
  gateway: AttachmentGateway = classoraApi,
) {
  const { targetType, targetId } = target;
  const [load, setLoad] = useState<Load>({ s: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const reload = useCallback(async () => {
    const r = await gateway.attachments(targetType, targetId);
    setLoad(r.ok ? { s: 'ready', items: r.data } : { s: 'error', key: r.error.messageKey });
  }, [gateway, targetType, targetId]);

  useEffect(() => {
    setLoad({ s: 'loading' });
    void reload();
  }, [reload]);

  const detach = async (attachmentId: string): Promise<void> => {
    setBusy(true);
    setError(null);
    const r = await gateway.detach(attachmentId);
    if (!r.ok) setError(r.error.messageKey);
    await reload();
    setBusy(false);
  };

  return { load, busy, error, reload, detach };
}

export function BoundRows(props: { state: ReturnType<typeof useAttachments>; editable: boolean }) {
  const { locale } = useLocale();
  const t = useMemo(() => createTranslator(locale), [locale]);
  const { load, busy, error, reload, detach } = props.state;
  return (
    <>
      {load.s === 'loading' ? (
        <p role="status" className="cl-muted">
          {t('state.loading')}
        </p>
      ) : null}
      {load.s === 'error' ? (
        <div role="alert">
          <p className="cl-error">{t(load.key)}</p>
          <button type="button" className="cl-btn cl-btn--ghost" onClick={() => void reload()}>
            {t('state.retry')}
          </button>
        </div>
      ) : null}
      {load.s === 'ready' && load.items.length > 0 ? (
        <ul className="cl-attachlist" aria-label={t('attach.title')}>
          {load.items.map((a) => (
            <AttachmentRow
              key={a.id}
              fileId={a.fileId}
              name={a.displayName}
              downloadLabel={t('attach.download', { name: a.displayName })}
              removeLabel={t('attach.remove', { name: a.displayName })}
              removeText={t('attach.removeShort')}
              busy={busy}
              onRemove={props.editable && a.canDetach ? () => void detach(a.id) : undefined}
            />
          ))}
        </ul>
      ) : null}
      {error === null ? null : (
        <p role="alert" className="cl-error">
          {t(error)}
        </p>
      )}
    </>
  );
}

/** Read-only list for people who view a lesson, assignment, note or submission. Renders nothing when empty. */
export function AttachmentList(props: {
  target: AttachmentTargetRef;
  gateway?: AttachmentGateway | undefined;
}) {
  const state = useAttachments(props.target, props.gateway);
  return <BoundRows state={state} editable={false} />;
}
