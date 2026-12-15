import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { LocaleProvider } from '@/shared/ui';
import { en, my } from '../i18n/messages';
import { NoteEditor, NotesFailure, NotesList, type NoteItem } from './NotesViews';

const render = (node: ReactElement, locale: 'en' | 'my' = 'en') =>
  renderToStaticMarkup(<LocaleProvider initialLocale={locale}>{node}</LocaleProvider>);
const ok = () => Promise.resolve({ ok: true as const });
const note = (over: Partial<NoteItem> = {}): NoteItem => ({
  id: 'n1',
  title: '<b>T</b>',
  body: '<img src=x onerror=alert(1)>',
  visibility: 'private',
  sharedWith: [],
  isOwner: true,
  readOnly: false,
  ...over,
});

describe('notes views', () => {
  it('lists notes with scope tabs, the privacy notice and an empty state', () => {
    const empty = render(<NotesList scope="mine" notes={[]} yearId="y" />);
    expect(empty).toContain('No notes here yet.');
    expect(empty).toContain('Administrators cannot read your private notes.');
    expect(empty).toContain('aria-current="page"');
    expect(render(<NotesList scope="class" notes={[note()]} yearId="y" />)).toContain(
      '&lt;b&gt;T&lt;/b&gt;',
    );
  });
  it('a non-owner sees a read-only escaped note without the editor or share controls', () => {
    const html = render(
      <NoteEditor
        note={note({ isOwner: false, readOnly: true, visibility: 'class' })}
        archived={false}
        candidates={[]}
        save={ok}
        saveShares={ok}
        remove={ok}
      />,
    );
    expect(html).toContain('You can read this note but not change it.');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('Share with');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
  it('the owner of a shared note sees recipients to choose, or an honest notice when no directory exists', () => {
    const withPeople = render(
      <NoteEditor
        note={note({ visibility: 'shared', sharedWith: ['u1'] })}
        archived={false}
        candidates={[
          { id: 'u1', label: 'Aye' },
          { id: 'u2', label: 'Bo' },
        ]}
        save={ok}
        saveShares={ok}
      />,
    );
    expect(withPeople).toContain('Aye');
    expect(withPeople).toMatch(/type="checkbox"[^>]*checked/);
    const none = render(
      <NoteEditor
        note={note({ visibility: 'shared' })}
        archived={false}
        candidates={[]}
        save={ok}
        saveShares={ok}
      />,
    );
    expect(none).toContain('member list is not available yet');
    const priv = render(
      <NoteEditor note={note()} archived={false} candidates={[]} save={ok} saveShares={ok} />,
    );
    expect(priv).toContain('Set visibility');
  });
  it('archived notes are read only for the owner too', () => {
    const html = render(
      <NoteEditor note={note({ readOnly: true })} archived candidates={[]} save={ok} />,
    );
    expect(html).toContain('archived year');
    expect(html).not.toContain('<form');
  });
  it('failure states and catalogs', () => {
    expect(render(<NotesFailure code="SERVICE_UNAVAILABLE" />)).toContain('not connected');
    expect(render(<NotesFailure code="FORBIDDEN" />)).toContain('role="alert"');
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
  });
});
