// Dependency-free guard against the YAML mistake that makes GitHub reject a workflow: an UNQUOTED plain scalar
// containing ": " (or " #"). Use a block scalar (`run: |`) or quotes instead. Not a YAML parser.
/** @typedef {{ rule: string, file: string, message: string }} Finding */

/** @param {Record<string,string>} files path -> yaml @returns {Finding[]} */
export function lintWorkflows(files) {
  /** @type {Finding[]} */
  const out = [];
  for (const [file, text] of Object.entries(files)) {
    text.split('\n').forEach((line, i) => {
      const m = /^\s*(?:-\s+)?([A-Za-z_-]+):\s+(.*)$/.exec(line);
      if (!m) return;
      const value = (m[2] ?? '').trim();
      if (value === '' || /^["'|>&*![{]/.test(value)) return;
      if (/:\s/.test(value) || /\s#/.test(value) || /:$/.test(value)) {
        out.push({
          rule: 'YAML-SCALAR',
          file,
          message: `line ${i + 1}: unquoted scalar for "${m[1]}" contains ": " or " #" — use a block scalar or quotes`,
        });
      }
    });
    if (/\t/.test(text))
      out.push({ rule: 'YAML-TAB', file, message: 'tab characters are not allowed in YAML' });
  }
  return out;
}
