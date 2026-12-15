import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintSqlStructure, splitStatements } from '../../scripts/lib/sql-structure.mjs';

const rules = (files: Record<string, string>): string[] =>
  lintSqlStructure(files)
    .map((f) => f.rule)
    .sort();
const FN =
  'create or replace function private.f(a int, b int default 1) returns int language plpgsql as $$ begin return a; end $$;';

describe('SQL structure checker: negative fixtures', () => {
  it('splits statements and respects quotes, comments and dollar-quoting', () => {
    const { statements, problems } = splitStatements(
      "select 'a;b'; -- c;\n/* d; */ do $x$ begin perform 1; end $x$; select 2;",
    );
    expect(problems).toEqual([]);
    expect(statements.map((s) => s.text.split(/\s/)[0])).toEqual(['select', 'do', 'select']);
  });
  it('flags unterminated strings, dollar bodies, block comments and missing semicolons', () => {
    expect(rules({ 'a.sql': "select 'oops;" })).toContain('LEX');
    expect(rules({ 'a.sql': 'do $$ begin null; end' })).toContain('LEX');
    expect(rules({ 'a.sql': '/* never closed select 1;' })).toContain('LEX');
    expect(rules({ 'a.sql': 'select 1' })).toContain('LEX');
  });
  it('flags statements that do not start with a SQL command', () => {
    expect(rules({ 'a.sql': 'craete table t (id int);' })).toEqual(['STMT']);
  });
  it('flags unbalanced IF / LOOP inside PL/pgSQL bodies, ignoring comments and strings', () => {
    expect(rules({ 'a.sql': 'do $$ begin if true then null; end; $$;' })).toContain('IF-BALANCE');
    expect(rules({ 'a.sql': 'do $$ begin if true then null; end if; end $$;' })).toEqual([]);
    expect(
      rules({ 'a.sql': "do $$ begin -- if in a comment\n raise notice 'if only'; end $$;" }),
    ).toEqual([]);
    expect(rules({ 'a.sql': 'do $$ begin for i in 1..2 loop null; end $$;' })).toContain(
      'LOOP-BALANCE',
    );
  });
  it('flags invalid SQLSTATE codes', () => {
    expect(
      rules({ 'a.sql': "do $$ begin raise exception 'x' using errcode = '4251'; end $$;" }),
    ).toContain('SQLSTATE');
    expect(
      rules({ 'a.sql': "do $$ begin raise exception 'x' using errcode = '42501'; end $$;" }),
    ).toEqual([]);
  });
  it('checks positional argument counts against definitions in the same tree', () => {
    expect(rules({ 'a.sql': `${FN} select private.f(1, 2);` })).toEqual([]);
    expect(rules({ 'a.sql': `${FN} select private.f(1);` })).toEqual([]);
    expect(rules({ 'a.sql': `${FN} select private.f();` })).toEqual(['ARITY']);
    expect(rules({ 'a.sql': `${FN} select private.f(1, 2, 3);` })).toEqual(['ARITY']);
    expect(rules({ 'a.sql': `${FN} select private.f(a => 1);` })).toEqual([]);
  });
  it('checks calls across files (tests calling migration functions) and nested parentheses', () => {
    expect(
      rules({ 'm.sql': FN, 't.sql': 'select private.f((select 1), coalesce(2, 3), 4);' }),
    ).toEqual(['ARITY']);
  });
});

describe('SQL structure checker: this repository', () => {
  it('collects the real function definitions (guards against a vacuous pass) and finds no problems', () => {
    const root = join(process.cwd(), 'supabase');
    const files: Record<string, string> = {};
    for (const d of ['migrations', 'tests/database']) {
      for (const f of readdirSync(join(root, d)))
        if (f.endsWith('.sql')) files[`${d}/${f}`] = readFileSync(join(root, d, f), 'utf8');
    }
    expect(Object.keys(files).length).toBeGreaterThanOrEqual(16);
    // Prove the arity table is populated: break a real call on purpose and expect it to be caught.
    const broken = { ...files, 'x.sql': 'select private.record_audit();' };
    expect(lintSqlStructure(broken).some((f) => f.rule === 'ARITY' && f.file === 'x.sql')).toBe(
      true,
    );
    expect(lintSqlStructure(files)).toEqual([]);
  });
});
