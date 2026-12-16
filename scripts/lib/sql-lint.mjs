// Static checks over supabase/migrations (RLS_POLICY_DESIGN.md §9 (h), DATABASE_SCHEMA.md §10).
// This is NOT a SQL parser and does not replace running the migrations plus pgTAP; it catches the classes of
// mistake that must never reach review: a public table without RLS, a definer function without a pinned
// search_path, a grant to anon, an ops function reachable by clients, a policy that defaults to PUBLIC.

/** @typedef {{ rule: string, file: string, message: string }} Finding */

/** Intentional server-only tables: RLS enabled, no client policy, no client grants. */
export const SERVER_ONLY_TABLES = [
  'system_state',
  'idempotency_keys',
  'background_jobs',
  'conversation_counters',
  'message_revisions',
  'drive_objects',
  'upload_sessions',
  'archive_runs',
  'backup_runs',
  'archive_manifests',
  'backup_verifications',
  'restore_tests',
  'archive_retention',
  'deletion_approvals',
  'drive_connections',
  'personal_drive_connections',
];

const stripSqlComments = (/** @type {string} */ s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');

/** @param {Record<string, string>} migrations file name -> sql @returns {Finding[]} */
export function lintMigrations(migrations) {
  /** @type {Finding[]} */
  const out = [];
  const names = Object.keys(migrations).sort();
  let prev = '';
  for (const name of names) {
    if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(name))
      out.push({
        rule: 'NAME',
        file: name,
        message: 'must match <14-digit timestamp>_<snake_case>.sql',
      });
    if (name <= prev)
      out.push({
        rule: 'ORDER',
        file: name,
        message: 'migration versions must be strictly increasing',
      });
    prev = name;
  }

  const all = names.map((n) => ({ name: n, sql: stripSqlComments(migrations[n] ?? '') }));
  const joined = all.map((m) => m.sql).join('\n');

  // 1. Every public table has RLS (via private.harden_table or ALTER TABLE ... ENABLE ROW LEVEL SECURITY).
  const tables = [];
  for (const m of all)
    for (const t of m.sql.matchAll(
      /create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_][a-z0-9_]*)/gi,
    ))
      tables.push({ file: m.name, table: t[1] ?? '' });
  for (const { file, table } of tables) {
    const hardened = new RegExp(`harden_table\\(\\s*'public\\.${table}'`, 'i').test(joined);
    const rls = new RegExp(
      `alter\\s+table\\s+(?:only\\s+)?public\\.${table}\\s+enable\\s+row\\s+level\\s+security`,
      'i',
    ).test(joined);
    if (!hardened && !rls)
      out.push({ rule: 'RLS', file, message: `public.${table} has no RLS enablement` });
  }

  // 2. Tables without any policy must be on the server-only allow-list.
  const withPolicy = new Set(
    [...joined.matchAll(/create\s+policy\s+[a-z_0-9"]+\s+on\s+public\.([a-z_][a-z0-9_]*)/gi)].map(
      (m) => m[1],
    ),
  );
  for (const { file, table } of tables) {
    if (!withPolicy.has(table) && !SERVER_ONLY_TABLES.includes(table)) {
      out.push({
        rule: 'POLICY',
        file,
        message: `public.${table} has RLS but no policy and is not on the server-only allow-list`,
      });
    }
  }

  for (const { name, sql } of all) {
    // 3. No privilege to anon, ever.
    // `alter default privileges ... grant ... to public` (restoring PostgreSQL's default, migration 0009) is reviewed
    // separately by pgTAP test 001; every OTHER grant to anon/PUBLIC is forbidden.
    for (const g of sql.matchAll(
      /(alter\s+default\s+privileges[^;]*?)?\bgrant\s+[^;]*?\bto\b[^;]*?;/gi,
    )) {
      const isDefaultPrivileges = g[1] !== undefined;
      if (/\banon\b/i.test(g[0]) && !/^\s*grant\s+usage/i.test(g[0]))
        out.push({
          rule: 'GRANT-ANON',
          file: name,
          message: `grant to anon: ${g[0].slice(0, 80)}`,
        });
      if (!isDefaultPrivileges && /\bto\s+public\b/i.test(g[0]))
        out.push({
          rule: 'GRANT-PUBLIC',
          file: name,
          message: `grant to PUBLIC: ${g[0].slice(0, 80)}`,
        });
    }
    // 4. Policies must name their roles (omitting TO means PUBLIC).
    for (const p of sql.matchAll(/create\s+policy\b[^;]*;/gi)) {
      if (!/\bto\s+(authenticated|service_role)\b/i.test(p[0]))
        out.push({
          rule: 'POLICY-ROLE',
          file: name,
          message: `policy without TO <role>: ${p[0].slice(0, 80)}`,
        });
    }
    // 5. ops functions are never granted to client roles.
    for (const g of sql.matchAll(/grant\s+execute\s+on\s+function\s+ops\.[^;]*?;/gi)) {
      if (/\b(anon|authenticated|public)\b/i.test(g[0].replace(/^[\s\S]*?\bto\b/i, ''))) {
        out.push({
          rule: 'OPS-GRANT',
          file: name,
          message: `ops function granted to a client role: ${g[0].slice(0, 80)}`,
        });
      }
    }
    // 6. Every SECURITY DEFINER function pins search_path.
    for (const f of sql.matchAll(
      /create\s+(?:or\s+replace\s+)?function\s+([a-z_]+\.[a-z_0-9]+)\s*\(([\s\S]*?)\bas\s+\$\$/gi,
    )) {
      const header = f[0];
      if (/security\s+definer/i.test(header) && !/set\s+search_path\s*=/i.test(header)) {
        out.push({
          rule: 'SEARCH-PATH',
          file: name,
          message: `${f[1]} is SECURITY DEFINER without a pinned search_path`,
        });
      }
    }
  }

  // 7. Every function in private/ops/public is explicitly revoked from PUBLIC (default privileges are not trusted).
  for (const m of all) {
    for (const f of m.sql.matchAll(
      /create\s+(?:or\s+replace\s+)?function\s+((?:private|ops|public)\.[a-z_0-9]+)\s*\(/gi,
    )) {
      const qn = (f[1] ?? '').toLowerCase();
      const direct = new RegExp(
        `revoke\\s+all\\s+on\\s+function\\s+${qn.replace('.', '\\.')}\\s*\\(`,
        'i',
      ).test(joined);
      const looped =
        new RegExp(`'${qn.replace('.', '\\.')}\\(`, 'i').test(joined) &&
        /revoke\s+all\s+on\s+function\s+%s/i.test(joined);
      if (!direct && !looped)
        out.push({
          rule: 'REVOKE-FN',
          file: m.name,
          message: `${qn} has no explicit REVOKE ... FROM PUBLIC`,
        });
    }
  }
  return out;
}
