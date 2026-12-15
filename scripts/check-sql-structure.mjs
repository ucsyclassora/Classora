#!/usr/bin/env node
// Offline lexical/structural SQL checks over migrations and pgTAP files (see lib/sql-structure.mjs for scope).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lintSqlStructure } from './lib/sql-structure.mjs';

const root = join(new URL('..', import.meta.url).pathname, 'supabase');
/** @type {Record<string, string>} */
const files = {};
for (const d of ['migrations', 'tests/database']) {
  for (const f of readdirSync(join(root, d)))
    if (f.endsWith('.sql')) files[`${d}/${f}`] = readFileSync(join(root, d, f), 'utf8');
}
const findings = lintSqlStructure(files);
if (findings.length > 0) {
  for (const f of findings) console.error(`[${f.rule}] ${f.file}: ${f.message}`);
  process.exit(1);
}
console.log(
  `SQL structure OK (${Object.keys(files).length} files). Lexical/structural only — NOT a substitute for \`npm run db:reset && npm run db:test\`.`,
);
