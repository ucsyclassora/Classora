#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { scanForSecrets } from './lib/secrets.mjs';

const root = new URL('..', import.meta.url).pathname;
/** @type {Record<string, string>} */
const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.next', '.git', 'coverage', 'package-lock.json'].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (statSync(p).size < 2_000_000 && !/\.(png|jpg|jpeg|gif|ico|woff2?|zip)$/i.test(name))
      files[relative(root, p).split('\\').join('/')] = readFileSync(p, 'utf8');
  }
})(root);

const findings = scanForSecrets(files);
if (findings.length > 0) {
  for (const f of findings) console.error(`[${f.rule}] ${f.file}: ${f.message}`);
  process.exit(1);
}
console.log(`Secret scan OK (${Object.keys(files).length} files).`);
