// Offline STRUCTURAL checks for SQL files. This is a lexer-level check, NOT a SQL parser and NOT a substitute
// for applying the migrations to PostgreSQL. It catches typo classes that would fail `supabase db reset`:
// unterminated quotes / dollar-quotes / block comments, statements that do not start with a known command,
// unbalanced IF / LOOP inside PL/pgSQL bodies, invalid SQLSTATE codes, and wrong positional argument counts
// when calling functions defined in the same tree (migrations + pgTAP files).

/** @typedef {{ rule: string, file: string, message: string }} Finding */

const STATEMENT_START = new Set([
  'create',
  'alter',
  'drop',
  'grant',
  'revoke',
  'insert',
  'update',
  'delete',
  'select',
  'do',
  'set',
  'reset',
  'begin',
  'rollback',
  'commit',
  'comment',
  'truncate',
  'with',
  'perform',
  'values',
  'savepoint',
  'release',
]);

/**
 * Split SQL into top-level statements, respecting '...' strings, "..." identifiers, -- and block comments, and
 * $tag$ ... $tag$ bodies. Returns statements with bodies kept verbatim; reports lexical problems.
 * @returns {{ statements: { text: string, bodies: string[], line: number }[], problems: string[] }}
 */
export function splitStatements(/** @type {string} */ sql) {
  const statements = [];
  const problems = [];
  let i = 0;
  let line = 1;
  let cur = '';
  let curBodies = [];
  let curLine = 1;
  const n = sql.length;
  const flush = () => {
    if (cur.trim() !== '') statements.push({ text: cur.trim(), bodies: curBodies, line: curLine });
    cur = '';
    curBodies = [];
  };
  while (i < n) {
    const c = sql[i] ?? '';
    const two = sql.slice(i, i + 2);
    if (cur.trim() === '') curLine = line;
    if (two === '--') {
      const e = sql.indexOf('\n', i);
      i = e === -1 ? n : e;
      continue;
    }
    if (two === '/*') {
      const e = sql.indexOf('*/', i + 2);
      if (e === -1) {
        problems.push(`line ${line}: unterminated block comment`);
        break;
      }
      line += (sql.slice(i, e).match(/\n/g) ?? []).length;
      i = e + 2;
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      for (;;) {
        const q = sql.indexOf("'", j);
        if (q === -1) {
          problems.push(`line ${line}: unterminated string literal`);
          j = n;
          break;
        }
        if (sql[q + 1] === "'") {
          j = q + 2;
          continue;
        }
        j = q + 1;
        break;
      }
      const chunk = sql.slice(i, j);
      line += (chunk.match(/\n/g) ?? []).length;
      cur += chunk;
      i = j;
      continue;
    }
    if (c === '"') {
      const q = sql.indexOf('"', i + 1);
      if (q === -1) {
        problems.push(`line ${line}: unterminated quoted identifier`);
        break;
      }
      cur += sql.slice(i, q + 1);
      i = q + 1;
      continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const e = sql.indexOf(tag, i + tag.length);
        if (e === -1) {
          problems.push(`line ${line}: unterminated dollar-quoted body ${tag}`);
          break;
        }
        const body = sql.slice(i + tag.length, e);
        curBodies.push(body);
        cur += tag + body + tag;
        line += (sql.slice(i, e + tag.length).match(/\n/g) ?? []).length;
        i = e + tag.length;
        continue;
      }
    }
    if (c === ';') {
      flush();
      i += 1;
      continue;
    }
    if (c === '\n') line += 1;
    cur += c;
    i += 1;
  }
  if (cur.trim() !== '') problems.push(`line ${curLine}: statement not terminated by ';'`);
  return { statements, problems };
}

const stripBodiesAndStrings = (/** @type {string} */ s) =>
  s
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g, '$$$$')
    .replace(/'(?:[^']|'')*'/g, "''");

/** Remove comments and string literals from a PL/pgSQL body so keyword counting is not fooled. */
const cleanBody = (/** @type {string} */ b) =>
  b
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:[^']|'')*'/g, "''");

/** Split on top-level commas (depth-aware). */
function splitTopLevel(/** @type {string} */ s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim() !== '') out.push(cur);
  return out;
}

/** Index of the ')' matching the '(' at `open`. */
function matchParen(/** @type {string} */ s, /** @type {number} */ open) {
  let depth = 0;
  for (let k = open; k < s.length; k += 1) {
    if (s[k] === '(') depth += 1;
    else if (s[k] === ')') {
      depth -= 1;
      if (depth === 0) return k;
    }
  }
  return -1;
}

/** @param {Record<string,string>} files name -> sql @returns {Finding[]} */
export function lintSqlStructure(files) {
  /** @type {Finding[]} */
  const out = [];
  /** @type {Map<string, {min: number, max: number}[]>} */
  const defs = new Map();
  const parsed = {};

  for (const [file, sql] of Object.entries(files)) {
    const { statements, problems } = splitStatements(sql);
    parsed[file] = statements;
    for (const p of problems) out.push({ rule: 'LEX', file, message: p });

    for (const st of statements) {
      const first = (/^[A-Za-z_]+/.exec(st.text)?.[0] ?? '').toLowerCase();
      if (!STATEMENT_START.has(first) && !/^\(/.test(st.text)) {
        out.push({
          rule: 'STMT',
          file,
          message: `line ${st.line}: unexpected statement start "${st.text.slice(0, 40)}"`,
        });
      }
      for (const raw of st.bodies) {
        const body = cleanBody(raw);
        const ifs = (body.match(/(?<!end\s)\bif\b/gi) ?? []).length;
        const endIfs = (body.match(/\bend\s+if\b/gi) ?? []).length;
        if (ifs !== endIfs)
          out.push({
            rule: 'IF-BALANCE',
            file,
            message: `line ${st.line}: ${ifs} IF vs ${endIfs} END IF in a body`,
          });
        const loops = (body.match(/(?<!end\s)\bloop\b/gi) ?? []).length;
        const endLoops = (body.match(/\bend\s+loop\b/gi) ?? []).length;
        if (loops !== endLoops)
          out.push({
            rule: 'LOOP-BALANCE',
            file,
            message: `line ${st.line}: ${loops} LOOP vs ${endLoops} END LOOP in a body`,
          });
        for (const m of body.matchAll(/errcode\s*=\s*''/gi)) void m;
      }
      for (const m of st.text.matchAll(/errcode\s*=\s*'([^']*)'/gi)) {
        if (!/^[0-9A-Z]{5}$/.test(m[1] ?? ''))
          out.push({
            rule: 'SQLSTATE',
            file,
            message: `line ${st.line}: invalid SQLSTATE "${m[1]}"`,
          });
      }
      for (const raw of st.bodies)
        for (const m of raw.matchAll(/errcode\s*=\s*'([^']*)'/gi)) {
          if (!/^[0-9A-Z]{5}$/.test(m[1] ?? ''))
            out.push({
              rule: 'SQLSTATE',
              file,
              message: `line ${st.line}: invalid SQLSTATE "${m[1]}"`,
            });
        }
      // function definitions -> arity table
      const head =
        /^create\s+(?:or\s+replace\s+)?function\s+((?:private|ops|public)\.[a-z_0-9]+)\s*\(/i.exec(
          stripBodiesAndStrings(st.text),
        );
      if (head) {
        const text = stripBodiesAndStrings(st.text);
        const open = text.indexOf('(', head[0].length - 1);
        const close = matchParen(text, open);
        const params = splitTopLevel(text.slice(open + 1, close))
          .map((p) => p.trim())
          .filter((p) => p !== '');
        const max = params.length;
        const min = params.filter((p) => !/\bdefault\b|:=/i.test(p) && !/^\s*=/.test(p)).length;
        const key = (head[1] ?? '').toLowerCase();
        defs.set(key, [...(defs.get(key) ?? []), { min, max }]);
      }
    }
  }

  // call-arity checks over everything (migrations + tests), including inside function bodies
  for (const [file, sql] of Object.entries(files)) {
    const text = sql
      .replace(/--[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'(?:[^']|'')*'/g, "''");
    for (const m of text.matchAll(/\b((?:private|ops|public)\.[a-z_0-9]+)\s*\(/gi)) {
      const key = (m[1] ?? '').toLowerCase();
      const candidates = defs.get(key);
      if (!candidates) continue;
      const before = text.slice(Math.max(0, (m.index ?? 0) - 60), m.index ?? 0).toLowerCase();
      if (/function\s*$/.test(before)) continue; // the definition / signature itself
      const open = (m.index ?? 0) + m[0].length - 1;
      const close = matchParen(text, open);
      if (close === -1) {
        out.push({ rule: 'ARITY', file, message: `unbalanced call to ${key}` });
        continue;
      }
      const inner = text.slice(open + 1, close);
      const args = splitTopLevel(inner).filter((a) => a.trim() !== '');
      if (args.some((a) => /=>/.test(a))) continue; // named notation: not checked positionally
      const n = args.length;
      if (!candidates.some((d) => n >= d.min && n <= d.max)) {
        const line = text.slice(0, m.index ?? 0).split('\n').length;
        out.push({
          rule: 'ARITY',
          file,
          message: `line ${line}: ${key} called with ${n} args; accepted: ${candidates.map((d) => `${d.min}..${d.max}`).join(' | ')}`,
        });
      }
    }
  }
  return out;
}
