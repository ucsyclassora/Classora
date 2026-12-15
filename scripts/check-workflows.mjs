#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lintWorkflows } from './lib/workflow-lint.mjs';

const dir = join(new URL('..', import.meta.url).pathname, '.github', 'workflows');
/** @type {Record<string, string>} */
const files = {};
for (const f of readdirSync(dir))
  if (/\.ya?ml$/.test(f)) files[`.github/workflows/${f}`] = readFileSync(join(dir, f), 'utf8');
const findings = lintWorkflows(files);
if (findings.length > 0) {
  for (const f of findings) console.error(`[${f.rule}] ${f.file}: ${f.message}`);
  process.exit(1);
}
console.log(`Workflow YAML OK (${Object.keys(files).length} files).`);
