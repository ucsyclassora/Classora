import { describe, expect, it } from 'vitest';
import { BOTTOM_NAV_HREFS, NAV_ENTRIES, activeHref, visibleNav } from './nav';

describe('navigation', () => {
  it('shows a member no management entries', () => {
    expect(visibleNav([]).filter((e) => e.group === 'manage')).toHaveLength(0);
  });
  it('shows an entry when any one of its permissions is held', () => {
    expect(visibleNav(['archive.operate']).some((e) => e.href === '/archive')).toBe(true);
  });
  it('marks the longest matching entry, and Home only on /', () => {
    expect(activeHref(NAV_ENTRIES, '/admin/learning/lessons/x')).toBe('/admin/learning');
    expect(activeHref(NAV_ENTRIES, '/')).toBe('/');
    expect(activeHref(NAV_ENTRIES, '/lessons/abc')).toBe('/lessons');
    expect(activeHref(NAV_ENTRIES, '/lessonsx')).toBeNull();
  });
  it('keeps every bottom bar destination reachable for a member', () => {
    const hrefs = visibleNav([]).map((e) => e.href);
    for (const href of BOTTOM_NAV_HREFS) expect(hrefs).toContain(href);
  });
});
