import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeBoundaries, extractSpecifiers } from '../../scripts/lib/boundaries.mjs';

const rules = (files: Record<string, string>): string[] =>
  analyzeBoundaries(files)
    .map((v) => v.rule)
    .sort();

describe('boundary analyzer: fixtures', () => {
  it('extracts static, re-export, side-effect and dynamic imports, ignoring comments', () => {
    const specs = extractSpecifiers(`
      import a from '@/x'; import type { B } from "./b"; export * from '../c'; import 'side';
      const d = await import('lazy'); // import nothing from 'commented'
      /* import z from 'block' */
    `);
    expect(specs).toEqual(['@/x', './b', '../c', 'side', 'lazy']);
  });

  it('allows module -> platform/shared and cross-module via index only', () => {
    expect(
      rules({
        'src/shared/contracts/index.ts': 'export const a = 1;',
        'src/platform/http/index.ts': "import { a } from '@/shared/contracts'; export { a };",
        'src/modules/identity/index.ts': "export * from './service';",
        'src/modules/identity/service.ts':
          "import { a } from '@/platform/http'; export const s = a;",
        'src/modules/learning/service.ts':
          "import { s } from '@/modules/identity'; export const l = s;",
      }),
    ).toEqual([]);
  });

  it('rejects deep cross-module imports (IR-2)', () => {
    expect(
      rules({
        'src/modules/identity/index.ts': 'export {};',
        'src/modules/identity/internal.ts': 'export const x = 1;',
        'src/modules/learning/service.ts':
          "import { x } from '@/modules/identity/internal'; export const l = x;",
      }),
    ).toEqual(['IR-2']);
  });

  it('rejects modules importing app/ and app importing module internals (IR-1/IR-2)', () => {
    expect(
      rules({
        'src/app/page.tsx': "import { x } from '@/modules/identity/internal'; export default x;",
        'src/modules/identity/internal.ts': 'export const x = 1;',
        'src/modules/identity/index.ts': 'export {};',
        'src/modules/identity/a.ts': "import p from '@/app/page'; export default p;",
      }),
    ).toEqual(['IR-1', 'IR-2']);
  });

  it('keeps platform and shared free of module/app imports (IR-3)', () => {
    expect(
      rules({
        'src/modules/identity/index.ts': 'export {};',
        'src/platform/http/index.ts': "import '@/modules/identity';",
        'src/shared/contracts/index.ts': "import '@/platform/http';",
      }),
    ).toEqual(['IR-3', 'IR-3']);
  });

  it('confines the service-role client (IR-6)', () => {
    const files = {
      'src/platform/supabase/service-client.ts': "import 'server-only'; export const c = 1;",
      'src/platform/supabase/ops.ts': "import { c } from './service-client'; export const o = c;",
      'src/modules/identity/index.ts':
        "import { c } from '@/platform/supabase/service-client'; export default c;",
    };
    expect(rules(files)).toEqual(['IR-6']);
    expect(
      rules({
        ...files,
        'src/modules/identity/index.ts': 'export {};',
        'src/modules/identity/ops-accounts.ts':
          "import { c } from '@/platform/supabase/service-client'; export default c;",
      }),
    ).toEqual([]);
  });

  it('flags client bundles that transitively reach server-only code (IR-7)', () => {
    const files = {
      'src/platform/supabase/server-client.ts': "import 'server-only'; export const s = 1;",
      'src/shared/ui/helper.ts':
        "import { s } from '@/platform/supabase/server-client'; export const h = s;",
      'src/shared/ui/Widget.tsx':
        "'use client';\nimport { h } from './helper'; export const W = h;",
    };
    const v = analyzeBoundaries(files);
    expect(v.some((x) => x.rule === 'IR-7' && x.file === 'src/shared/ui/Widget.tsx')).toBe(true);
    expect(rules({ ...files, 'src/shared/ui/helper.ts': 'export const h = 1;' })).toEqual([]);
  });

  it('flags client components importing next/headers or any server.ts entry', () => {
    expect(
      rules({
        'src/shared/ui/A.tsx':
          "'use client';\nimport { cookies } from 'next/headers'; export const a = cookies;",
      }),
    ).toEqual(['IR-7']);
    expect(
      rules({
        'src/platform/authz/server.ts': 'export const x = 1;',
        'src/shared/ui/B.tsx':
          "'use client';\nimport { x } from '@/platform/authz/server'; export const b = x;",
      }).includes('IR-7'),
    ).toBe(true);
  });

  it('reports unresolved @/ aliases', () => {
    expect(
      rules({ 'src/app/page.tsx': "import x from '@/nope/missing'; export default x;" }),
    ).toEqual(['RESOLVE']);
  });
});

describe('boundary analyzer: this repository', () => {
  it('has no violations', () => {
    const root = process.cwd();
    const files: Record<string, string> = {};
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx|mjs|js|json|css)$/.test(name))
          files[relative(root, p).split('\\').join('/')] = readFileSync(p, 'utf8');
      }
    };
    walk(join(root, 'src'));
    expect(analyzeBoundaries(files)).toEqual([]);
  });
});
