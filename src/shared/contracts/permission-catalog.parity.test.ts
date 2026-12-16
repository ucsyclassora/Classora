import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERMISSION_CATALOG, PERMISSION_KEYS } from './auth';

const migrationsDir = join(process.cwd(), 'supabase', 'migrations');
const allSql = readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(migrationsDir, f), 'utf8'))
  .join('\n');

interface Row {
  key: string;
  module: string;
  description: string;
  ownerOnly: boolean;
  seniorAdminDefault: boolean;
  delegableToAdmin: boolean;
}

function seedRows(): Row[] {
  const re =
    /\('([a-z_.]+)',\s*'([a-z_]+)',\s*'((?:[^']|'')*)',\s*(true|false),\s*(true|false),\s*(true|false)\)/g;
  const rows: Row[] = [];
  for (const m of allSql.matchAll(re)) {
    rows.push({
      key: m[1] ?? '',
      module: m[2] ?? '',
      description: (m[3] ?? '').replace(/''/g, "'"),
      ownerOnly: m[4] === 'true',
      seniorAdminDefault: m[5] === 'true',
      delegableToAdmin: m[6] === 'true',
    });
  }
  return rows;
}

describe('PERMISSION_KEYS / PERMISSION_CATALOG <-> permission_catalog seed (CI contract test)', () => {
  const rows = seedRows();

  it('seeds exactly the TypeScript keys, in any order, with no duplicates', () => {
    expect(rows.map((r) => r.key).sort()).toEqual([...PERMISSION_KEYS].sort());
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it('matches module, flags and description for every key', () => {
    for (const row of rows) {
      const ts = PERMISSION_CATALOG[row.key as (typeof PERMISSION_KEYS)[number]];
      expect(ts.module).toBe(row.module);
      expect(ts.ownerOnly).toBe(row.ownerOnly);
      expect(ts.seniorAdminDefault).toBe(row.seniorAdminDefault);
      expect(ts.delegableToAdmin).toBe(row.delegableToAdmin);
      expect(ts.description).toBe(row.description);
    }
  });

  it('keeps owner-only keys exclusive (mirrors the SQL CHECK constraint)', () => {
    for (const key of PERMISSION_KEYS) {
      const e = PERMISSION_CATALOG[key];
      if (e.ownerOnly) {
        expect(e.seniorAdminDefault).toBe(false);
        expect(e.delegableToAdmin).toBe(false);
      }
    }
  });

  it('only delegates keys that Senior Admins hold by default (no amplification path)', () => {
    for (const key of PERMISSION_KEYS) {
      if (PERMISSION_CATALOG[key].delegableToAdmin)
        expect(PERMISSION_CATALOG[key].seniorAdminDefault).toBe(true);
    }
  });

  it('keeps announcements.manage delegable to Admin like the other content-management keys (D-V2-001)', () => {
    const e = PERMISSION_CATALOG['announcements.manage'];
    expect(e.module).toBe('feed');
    expect(e.ownerOnly).toBe(false);
    expect(e.seniorAdminDefault).toBe(true);
    expect(e.delegableToAdmin).toBe(true);
  });

  it('matches the documented catalog size', () => {
    expect(PERMISSION_KEYS.length).toBe(35);
  });
});
