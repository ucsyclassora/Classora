/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useId, useState } from 'react';
import type { ClassoraApi } from '../../api-client';
import type { FeedItem, FeedItemDetail, FeedTag } from '../../contracts';
import { formatInstant, hasMessage, type MessageKey } from '../../i18n';
import { downloadHref } from '../download';
import { ChevronIcon, PaperclipIcon } from '../icons';
import { useLocale } from '../LocaleProvider';

type Detail =
  | { s: 'idle' }
  | { s: 'loading' }
  | { s: 'error'; key: MessageKey }
  | { s: 'ready'; data: FeedItemDetail };

/** Tags are data: translate system keys when the catalogue knows them, otherwise show what the server sent. */
export function tagText(tag: FeedTag, locale: 'en' | 'my', t: (key: MessageKey) => string): string {
  if (!tag.labelIsI18nKey) return tag.label;
  if (hasMessage(locale, tag.label)) return t(tag.label as MessageKey);
  return tag.label.split('.').pop() ?? tag.label;
}

export function FeedCard(props: {
  item: FeedItem;
  api: ClassoraApi;
  onEdit: (id: string) => void;
  onDelete: (item: FeedItem) => void;
}) {
  const { item, api } = props;
  const { t, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Detail>({ s: 'idle' });
  const panelId = useId();

  const load = (): void => {
    setDetail({ s: 'loading' });
    void api.feedDetail(item.kind, item.id).then((r) => {
      setDetail(r.ok ? { s: 'ready', data: r.data } : { s: 'error', key: r.error.messageKey });
    });
  };
  const toggle = (): void => {
    const next = !open;
    setOpen(next);
    if (next && !item.detailIncluded && detail.s === 'idle') load();
  };

  return (
    <li className="cl-card cl-feed__item" data-kind={item.kind}>
      <div className="cl-feed__head">
        <p className="cl-feed__meta">
          <span>{t(`feed.kind.${item.kind}`)}</span>
          <time dateTime={item.occursAt}>{formatInstant(item.occursAt, locale)}</time>
        </p>
        <h3 className="cl-feed__title">
          <button
            type="button"
            className="cl-feed__toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={toggle}
          >
            <span>{item.title}</span>
            <ChevronIcon />
          </button>
        </h3>
        {item.tags.length === 0 ? null : (
          <ul className="cl-tags" aria-label={t('feed.tags')}>
            {item.tags.map((tag, index) => (
              <li
                key={`${tag.key}-${index}`}
                className={`cl-tag cl-tag--${tag.tone}`}
                data-tag={tag.key}
              >
                {tagText(tag, locale, t)}
              </li>
            ))}
          </ul>
        )}
        {item.summary === '' || (open && item.detailIncluded) ? null : (
          <p className="cl-feed__summary">{item.summary}</p>
        )}
      </div>
      <div id={panelId} className="cl-feed__detail" hidden={!open}>
        {!open ? null : (
          <>
            {item.detailIncluded ? (
              <p className="cl-pre" data-selectable>
                {item.summary}
              </p>
            ) : null}
            {detail.s === 'loading' ? (
              <div role="status">
                <span className="cl-sr-only">{t('feed.detail.loading')}</span>
                <div className="cl-skeleton" />
                <div className="cl-skeleton cl-skeleton--short" />
              </div>
            ) : null}
            {detail.s === 'error' ? (
              <div role="alert">
                <p className="cl-error">{t(detail.key)}</p>
                <button type="button" className="cl-btn cl-btn--ghost" onClick={load}>
                  {t('state.retry')}
                </button>
              </div>
            ) : null}
            {detail.s === 'ready' ? (
              <>
                <p className="cl-pre" data-selectable>
                  {detail.data.body}
                </p>
                {detail.data.attachments.length === 0 ? null : (
                  <ul className="cl-attachlist" aria-label={t('attach.title')}>
                    {detail.data.attachments.map((a) => (
                      <li key={a.attachmentId}>
                        <a className="cl-attach__link" href={downloadHref(a.fileId)} download>
                          <PaperclipIcon size={18} />
                          <span>{a.displayName}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : null}
            {item.kind === 'announcement' ? (
              <p className="cl-muted">{t('feed.author', { name: item.authorName })}</p>
            ) : null}
            {item.kind === 'schedule' && item.location !== null ? (
              <p className="cl-muted">{t('feed.location', { place: item.location })}</p>
            ) : null}
            {item.kind === 'announcement' && item.canManage ? (
              <div className="cl-actions">
                <button
                  type="button"
                  className="cl-btn cl-btn--ghost"
                  onClick={() => props.onEdit(item.id)}
                >
                  {t('feed.edit')}
                </button>
                <button
                  type="button"
                  className="cl-btn cl-btn--ghost"
                  onClick={() => props.onDelete(item)}
                >
                  {t('feed.delete')}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </li>
  );
}
