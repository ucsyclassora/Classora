import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintMigrations } from '../../scripts/lib/sql-lint.mjs';

const N = '20261210000001_x.sql';
const rules = (m: Record<string, string>): string[] =>
  lintMigrations(m)
    .map((f) => f.rule)
    .sort();

describe('migration linter: fixtures', () => {
  it('flags a public table without RLS', () => {
    expect(rules({ [N]: 'create table public.t (id int);' })).toContain('RLS');
  });
  it('accepts hardened tables with a policy', () => {
    expect(
      rules({
        [N]: "create table public.t (id int); select private.harden_table('public.t'); create policy p on public.t for select to authenticated using (true);",
      }),
    ).toEqual([]);
  });
  it('flags RLS-enabled tables that have no policy and are not server-only', () => {
    expect(
      rules({ [N]: "create table public.t (id int); select private.harden_table('public.t');" }),
    ).toEqual(['POLICY']);
    expect(
      rules({
        [N]: "create table public.system_state (id int); select private.harden_table('public.system_state');",
      }),
    ).toEqual([]);
  });
  it('flags grants to anon/PUBLIC and policies without a role', () => {
    const base = "create table public.t (id int); select private.harden_table('public.t');";
    expect(
      rules({
        [N]: `${base} create policy p on public.t for select to authenticated using (true); grant select on public.t to anon;`,
      }),
    ).toContain('GRANT-ANON');
    expect(
      rules({ [N]: `${base} create policy p on public.t for select using (true);` }),
    ).toContain('POLICY-ROLE');
  });
  it('flags SECURITY DEFINER without a pinned search_path', () => {
    const sql =
      'create or replace function private.f() returns int language sql security definer as $$ select 1 $$; revoke all on function private.f() from public;';
    expect(rules({ [N]: sql })).toEqual(['SEARCH-PATH']);
    expect(rules({ [N]: sql.replace('as $$', "set search_path = '' as $$") })).toEqual([]);
  });
  it('flags functions without an explicit revoke and ops grants to client roles', () => {
    expect(
      rules({ [N]: 'create function ops.f() returns int language sql as $$ select 1 $$;' }),
    ).toContain('REVOKE-FN');
    const bad =
      'create function ops.f() returns int language sql as $$ select 1 $$; revoke all on function ops.f() from public; grant execute on function ops.f() to authenticated;';
    expect(rules({ [N]: bad })).toContain('OPS-GRANT');
  });
  it('flags explicit grants to PUBLIC but allows restoring the default function privilege', () => {
    const base =
      "create table public.t (id int); select private.harden_table('public.t'); create policy p on public.t for select to authenticated using (true);";
    expect(rules({ [N]: `${base} grant select on public.t to public;` })).toContain('GRANT-PUBLIC');
    expect(
      rules({ [N]: `${base} alter default privileges grant execute on functions to public;` }),
    ).toEqual([]);
  });
  it('enforces file naming and ordering', () => {
    expect(rules({ '0001_bad.sql': '' })).toContain('NAME');
  });
});

describe('migration linter: this repository', () => {
  it('has no findings', () => {
    const dir = join(process.cwd(), 'supabase', 'migrations');
    const files: Record<string, string> = {};
    for (const f of readdirSync(dir))
      if (f.endsWith('.sql')) files[f] = readFileSync(join(dir, f), 'utf8');
    expect(lintMigrations(files)).toEqual([]);
  });
});
