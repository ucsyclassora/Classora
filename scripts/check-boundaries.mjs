#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { analyzeBoundaries } from './lib/boundaries.mjs';

const root = new URL('..', import.meta.url).pathname;
/** @type {Record<string, string>} */
const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.next', '.git', 'coverage'].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|mjs|js|json|css)$/.test(name))
      files[relative(root, p).split('\\').join('/')] = readFileSync(p, 'utf8');
  }
})(join(root, 'src'));

const violations = analyzeBoundaries(files);
if (violations.length > 0) {
  for (const v of violations) console.error(`[${v.rule}] ${v.file}: ${v.message}`);
  console.error(`\n${violations.length} module-boundary violation(s).`);
  process.exit(1);
}
console.log(`Module boundaries OK (${Object.keys(files).length} files scanned).`);
