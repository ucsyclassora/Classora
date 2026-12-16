#!/usr/bin/env node
// Post-build check: the service-role key (name or value) must not appear in browser bundles.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const staticDir = join(root, '.next', 'static');
if (!existsSync(staticDir)) {
  console.error('.next/static not found — run `npm run build` first.');
  process.exit(1);
}
const secretValue = process.env.SUPABASE_SERVICE_ROLE_KEY;
const needles = ['SUPABASE_SERVICE_ROLE_KEY', 'service_role'];
if (secretValue && secretValue.length >= 20 && !/(REPLACE_|YOUR_)/.test(secretValue))
  needles.push(secretValue);

let bad = 0;
let scanned = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|css|map|json|html)$/.test(name)) {
      scanned += 1;
      const text = readFileSync(p, 'utf8');
      for (const n of needles)
        if (text.includes(n)) {
          console.error(`LEAK: ${p} contains "${n === secretValue ? '<service key value>' : n}"`);
          bad += 1;
        }
    }
  }
})(staticDir);
if (bad > 0) process.exit(1);
console.log(`Client bundle OK (${scanned} files scanned).`);
