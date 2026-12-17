/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

export interface TabDef {
  readonly id: string;
  readonly label: string;
  readonly content: ReactNode;
}

/**
 * Tabs whose panels are all rendered up front, so switching is instant (no server round trip, no waiting).
 * The address bar follows the active tab (`?tab=`) so a reload or a shared link opens the same tab.
 */
export function TabPanels(props: {
  label: string;
  tabs: readonly TabDef[];
  initial: string;
  /** Tab that has no query parameter (the first one by default). */
  param?: string;
}) {
  const { tabs, param = 'tab' } = props;
  const [active, setActive] = useState(
    tabs.some((t) => t.id === props.initial) ? props.initial : (tabs[0]?.id ?? ''),
  );
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    tabs.findIndex((t) => t.id === active),
  );

  const select = (id: string): void => {
    setActive(id);
    const url = new URL(window.location.href);
    if (id === tabs[0]?.id) url.searchParams.delete(param);
    else url.searchParams.set(param, id);
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  };
  const move = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const last = tabs.length - 1;
    let next = index;
    if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;
    event.preventDefault();
    const target = tabs[next];
    if (target === undefined) return;
    select(target.id);
    refs.current[next]?.focus();
  };

  return (
    <>
      <div
        className="cl-tabs"
        role="tablist"
        aria-label={props.label}
        style={{ '--n': tabs.length, '--i': index } as CSSProperties}
      >
        <span className="cl-tabs__thumb" aria-hidden="true" />
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === active}
            aria-controls={`panel-${t.id}`}
            tabIndex={t.id === active ? 0 : -1}
            className="cl-tabs__tab"
            onClick={() => select(t.id)}
            onKeyDown={move}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          id={`panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`tab-${t.id}`}
          hidden={t.id !== active}
          className="cl-tabpanel"
        >
          {t.content}
        </div>
      ))}
    </>
  );
}
