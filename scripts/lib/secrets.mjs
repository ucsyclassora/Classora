// Repository secret scan: names/placeholders only may be committed (OWNER_NEXT_STEPS: GitHub rules).
/** @typedef {{ rule: string, file: string, message: string }} Finding */

const PLACEHOLDER = /(YOUR_|REPLACE_|CHANGE_ME|EXAMPLE|PLACEHOLDER|<[^>]+>)/i;

const PATTERNS = [
  { rule: 'JWT', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { rule: 'GOOGLE-SECRET', re: /GOCSPX-[A-Za-z0-9_-]{20,}/ },
  { rule: 'GOOGLE-API-KEY', re: /AIza[0-9A-Za-z_-]{35}/ },
  { rule: 'PRIVATE-KEY', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { rule: 'SUPABASE-SECRET-KEY', re: /sb_secret_[A-Za-z0-9_-]{16,}/ },
];

/** @param {Record<string, string>} files repo-relative path -> content @returns {Finding[]} */
export function scanForSecrets(files) {
  /** @type {Finding[]} */
  const out = [];
  for (const [file, content] of Object.entries(files)) {
    if (/(^|\/)\.env(\.|$)/.test(file) && !/\.env\.example$/.test(file)) {
      out.push({
        rule: 'ENV-FILE',
        file,
        message: 'environment files must never be committed (only .env.example)',
      });
    }
    if (
      /\.test\.(ts|tsx|mjs)$/.test(file) ||
      file.startsWith('tests/') ||
      file.startsWith('docs/architecture/source/') ||
      file.startsWith('scripts/lib/')
    )
      continue;
    for (const { rule, re } of PATTERNS)
      if (re.test(content)) out.push({ rule, file, message: 'looks like a real credential' });
    for (const m of content.matchAll(
      /^[ \t]*(?:export[ \t]+)?([A-Z][A-Z0-9_]*(?:SECRET|SERVICE_ROLE_KEY|PRIVATE_KEY|TOKEN_ENCRYPTION_KEY|PASSWORD))[ \t]*=[ \t]*(\S*)[ \t]*$/gm,
    )) {
      const value = (m[2] ?? '').replace(/^["']|["']$/g, '');
      if (value !== '' && !PLACEHOLDER.test(value))
        out.push({ rule: 'ENV-VALUE', file, message: `${m[1]} has a non-placeholder value` });
    }
    if (/NEXT_PUBLIC_[A-Z_]*(SERVICE|SECRET|PRIVATE)/.test(content))
      out.push({
        rule: 'PUBLIC-SECRET-NAME',
        file,
        message: 'a NEXT_PUBLIC_ variable name suggests a secret would reach the browser',
      });
    if (
      file.startsWith('src/') &&
      !file.startsWith('src/platform/') &&
      /SUPABASE_SERVICE_ROLE_KEY/.test(content)
    ) {
      out.push({
        rule: 'SERVICE-KEY-REF',
        file,
        message: 'only src/platform may reference the service-role key',
      });
    }
  }
  return out;
}
