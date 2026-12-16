import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src', 'shared', 'ui', 'globals.css'), 'utf8');

describe('global selection rule', () => {
  it('disables selection and touch callout on ordinary content', () => {
    expect(/body\s*\{[^}]*user-select:\s*none/.test(css)).toBe(true);
    expect(/body\s*\{[^}]*-webkit-touch-callout:\s*none/.test(css)).toBe(true);
  });
  it('disables image dragging', () => {
    expect(/img\s*\{[^}]*user-drag:\s*none/.test(css)).toBe(true);
  });
  it('re-enables selection for inputs, textareas, code and opted-in regions', () => {
    const rule = /input,\s*textarea[\s\S]*?\{([^}]*)\}/.exec(css);
    expect(rule?.[0]).toContain('[data-selectable]');
    expect(rule?.[0]).toContain('code');
    expect(rule?.[1]).toContain('user-select: text');
  });
  it('defines light and dark tokens and the three theme modes', () => {
    expect(css).toContain(":root[data-theme='dark']");
    expect(css).toContain(":root[data-theme='system']");
    expect(css).toContain('--color-bg');
  });
});
