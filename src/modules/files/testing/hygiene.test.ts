import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from '@/shared/contracts';

/**
 * Static guardrails over ALL Member 4 modules (files, drive, archive). They encode the security/UX rules that a
 * unit test cannot otherwise see: secrets handling, XSS sinks, emoji icons, uncatalogued audit actions.
 */
const ROOT = join(process.cwd(), 'src', 'modules');
const MODULES = ['files', 'drive', 'archive'] as const;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const all = MODULES.flatMap((m) => walk(join(ROOT, m)));
const source = all.filter((p) => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p));
/** Source text with comments removed (rules apply to code, not to prose that mentions the rule). */
const read = (p: string): string =>
  readFileSync(p, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const rel = (p: string): string => p.slice(process.cwd().length + 1);

describe('module hygiene (files, drive, archive)', () => {
  it('scans a meaningful number of files', () => {
    expect(source.length).toBeGreaterThan(40);
  });

  it('never reads the environment (secrets and config are injected by the composition root)', () => {
    for (const p of source)
      expect(read(p), rel(p)).not.toMatch(/process\.env|import\.meta\.env|NEXT_PUBLIC_/);
  });

  it('never logs with console and never touches browser storage', () => {
    for (const p of source) {
      expect(read(p), rel(p)).not.toMatch(/\bconsole\.(log|info|warn|error|debug)\b/);
      expect(read(p), rel(p)).not.toMatch(/\b(localStorage|sessionStorage|document\.cookie)\b/);
    }
  });

  it('has no XSS or code-injection sinks', () => {
    for (const p of source)
      expect(read(p), rel(p)).not.toMatch(
        /dangerouslySetInnerHTML|\binnerHTML\b|\beval\(|new Function\(|document\.write/,
      );
  });

  it('uses no emoji in interface code (inline SVG icons only)', () => {
    for (const p of source.filter((f) => /\/ui\//.test(f)))
      expect(read(p), rel(p)).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('does not use gradients or hard-coded theme colors in module CSS', () => {
    for (const p of all.filter((f) => f.endsWith('.css'))) {
      const css = read(p);
      expect(css, rel(p)).not.toMatch(/gradient\(/);
      expect(css, rel(p)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });

  it('records ONLY catalogued audit actions', () => {
    const catalog = new Set<string>(AUDIT_ACTIONS);
    const used = new Set<string>();
    for (const p of source)
      for (const m of read(p).matchAll(/action:\s*['"]([a-z_]+\.[a-z_.]+)['"]/g))
        used.add(m[1] ?? '');
    for (const m of source.flatMap((p) =>
      [...read(p).matchAll(/'((?:file|drive|archive)\.[a-z_.]+)'/g)].map((x) => x[1] ?? ''),
    )) {
      if (catalog.has(m)) used.add(m);
    }
    expect(used.size).toBeGreaterThan(10);
    for (const a of used) expect(catalog.has(a), a).toBe(true);
  });

  it("never imports the Supabase service client, provider SDKs or other members' internals", () => {
    for (const p of source) {
      const text = read(p);
      expect(text, rel(p)).not.toMatch(
        /platform\/supabase|service[_-]?role|googleapis['"]|from ['"]google/i,
      );
    }
  });

  it('does not import another module through anything but its index', () => {
    for (const p of source) {
      for (const m of read(p).matchAll(/from ['"]@\/modules\/([a-z-]+)\/([^'"]+)['"]/g))
        throw new Error(`${rel(p)} deep-imports @/modules/${m[1] ?? ''}/${m[2] ?? ''}`);
    }
  });
});
