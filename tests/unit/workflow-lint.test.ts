import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintWorkflows } from '../../scripts/lib/workflow-lint.mjs';

const rules = (yaml: string): string[] => lintWorkflows({ 'w.yml': yaml }).map((f) => f.rule);

describe('workflow YAML guard', () => {
  it('flags the exact mistake that broke v0.1.1 (unquoted scalar containing ": ")', () => {
    expect(
      rules(
        "    steps:\n      - run: test -f x || (echo 'x is missing: run npm install' && exit 1)\n",
      ),
    ).toEqual(['YAML-SCALAR']);
    expect(rules('      - run: echo hi # trailing comment\n')).toEqual(['YAML-SCALAR']);
  });
  it('accepts block scalars, quoted scalars and plain values', () => {
    expect(rules("      - run: |\n          echo 'a: b'\n")).toEqual([]);
    expect(
      rules(
        '      - name: "Require: lockfile"\n      - uses: actions/checkout@v4\n      - run: npm ci\n',
      ),
    ).toEqual([]);
    expect(rules('    runs-on: ubuntu-latest\n    timeout-minutes: 20\n')).toEqual([]);
  });
  it('flags tabs', () => {
    expect(rules('jobs:\n\tbuild: {}\n')).toContain('YAML-TAB');
  });
  it('this repository workflows are clean', () => {
    const dir = join(process.cwd(), '.github', 'workflows');
    const files: Record<string, string> = {};
    for (const f of readdirSync(dir)) files[f] = readFileSync(join(dir, f), 'utf8');
    expect(lintWorkflows(files)).toEqual([]);
  });
});
