#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lintMigrations } from './lib/sql-lint.mjs';

const root = new URL('..', import.meta.url).pathname;
const dir = join(root, 'supabase', 'migrations');
if (!existsSync(dir)) {
  console.error('supabase/migrations not found');
  process.exit(1);
}
/** @type {Record<string, string>} */
const migrations = {};
for (const name of readdirSync(dir))
  if (name.endsWith('.sql')) migrations[name] = readFileSync(join(dir, name), 'utf8');

const findings = lintMigrations(migrations);
// Only Account 1 may add migrations (ADR-006): any file outside supabase/migrations named *migration* is suspicious.
if (findings.length > 0) {
  for (const f of findings) console.error(`[${f.rule}] ${f.file}: ${f.message}`);
  console.error(`\n${findings.length} migration finding(s).`);
  process.exit(1);
}
console.log(
  `Migrations OK (${Object.keys(migrations).length} files). NOTE: static checks only — run \`npm run db:reset && npm run db:test\` for the real verification.`,
);
