import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocaleProvider } from '@/shared/ui';
import { ActionForm } from './ActionForm';

const noop = () => Promise.resolve({ ok: true as const });

describe('ActionForm render (server-side smoke test)', () => {
  const html = (locale: 'en' | 'my') =>
    renderToStaticMarkup(
      <LocaleProvider initialLocale={locale}>
        <ActionForm
          action={noop}
          submitLabel="Go"
          fields={[
            { name: 'email', label: 'Email', type: 'email', required: true, autoComplete: 'email' },
            {
              name: 'password',
              label: 'Password',
              type: 'password',
              required: true,
              hint: 'At least 10 characters',
            },
            { name: 'rememberMe', label: 'Remember me', type: 'checkbox' },
            { name: 'to', label: '', type: 'hidden', defaultValue: 'approved' },
          ]}
        />
      </LocaleProvider>,
    );

  it('every visible control has an associated label, and hints are linked with aria-describedby', () => {
    const out = html('en');
    const ids = [...out.matchAll(/<label[^>]*for="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(3);
    for (const id of ids) expect(out.includes(`id="${id}"`)).toBe(true);
    expect(out).toContain('aria-describedby');
    expect(out).toContain('autoComplete="email"');
  });

  it('hidden fields are real hidden inputs with their value; the submit button is a real button', () => {
    const out = html('en');
    expect(out).toContain('type="hidden"');
    expect(out).toContain('value="approved"');
    expect(out).toContain('type="submit"');
    expect(out).not.toContain('role="alert"');
  });

  it('renders in both locales without throwing', () => {
    expect(html('my')).toContain('<form');
  });
});
