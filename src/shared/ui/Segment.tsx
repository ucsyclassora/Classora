/** @jsxRuntime automatic @jsxImportSource react */
import type { ReactNode } from 'react';

/**
 * One block of a page: an optional header row (title on the left, tools on the right) over a body. Pages are
 * stacks of segments inside `.cl-page`, so every screen gets the same rhythm, radius and spacing.
 * `tone="page"` marks the segment that holds the page title.
 */
export function Segment(props: {
  title?: ReactNode;
  /** Heading level of the title; the page-title segment uses 1. */
  level?: 1 | 2 | 3;
  titleId?: string;
  tools?: ReactNode;
  children?: ReactNode;
  tone?: 'page';
  /** Remove the body padding (lists and grids that draw their own edges). */
  flush?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const { title, level = 2, titleId, tools, children, tone, flush, className } = props;
  const Heading = `h${level}` as const;
  const classes = [
    'cl-segment',
    tone === 'page' ? 'cl-segment--page' : '',
    flush ? 'cl-segment--flush' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <section
      className={classes}
      {...(titleId !== undefined && title !== undefined ? { 'aria-labelledby': titleId } : {})}
      {...(props['aria-label'] === undefined ? {} : { 'aria-label': props['aria-label'] })}
    >
      {title !== undefined || tools !== undefined ? (
        <div className="cl-segment__head">
          {title !== undefined ? (
            <Heading
              className="cl-segment__title"
              {...(titleId === undefined ? {} : { id: titleId })}
            >
              {title}
            </Heading>
          ) : (
            <span />
          )}
          {tools !== undefined ? <div className="cl-segment__tools">{tools}</div> : null}
        </div>
      ) : null}
      {children === undefined || children === null || children === false ? null : (
        <div className="cl-segment__body">{children}</div>
      )}
    </section>
  );
}
