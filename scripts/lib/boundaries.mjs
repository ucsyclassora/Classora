// Module-boundary analysis (SYSTEM_ARCHITECTURE.md §3, IR-1 … IR-9). Pure: takes {path: source}, returns violations.
// Dependency-free so it runs in CI before `npm ci` succeeds and can be unit-tested.

/** @typedef {{ rule: string, file: string, message: string }} Violation */

const EXTENSIONS = ['.ts', '.tsx', '.mjs', '.js', '.json', '.css'];
const isTest = (/** @type {string} */ p) => /\.test\.(ts|tsx)$/.test(p) || p.startsWith('tests/');

/** Strip comments so commented-out imports do not count. Strings are left alone (good enough for import scanning). */
function stripComments(/** @type {string} */ src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** @returns {string[]} module specifiers */
export function extractSpecifiers(/** @type {string} */ source) {
  const src = stripComments(source);
  const out = [];
  const patterns = [
    /\bimport\s+(?:type\s+)?[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
    /\bexport\s+(?:type\s+)?[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of src.matchAll(re)) if (m[1]) out.push(m[1]);
  return out;
}

const dirname = (/** @type {string} */ p) => p.split('/').slice(0, -1).join('/');

function normalize(/** @type {string} */ p) {
  const parts = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

/** Resolve a specifier to a repo-relative file, or null for external packages / unresolvable. */
export function resolveSpecifier(
  /** @type {string} */ fromFile,
  /** @type {string} */ spec,
  /** @type {Set<string>} */ fileSet,
) {
  let base;
  if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith('.')) base = normalize(`${dirname(fromFile)}/${spec}`);
  else return null;
  const candidates = [
    base,
    ...EXTENSIONS.map((e) => base + e),
    ...EXTENSIONS.map((e) => `${base}/index${e}`),
  ];
  return candidates.find((c) => fileSet.has(c)) ?? null;
}

export function classify(/** @type {string} */ file) {
  const m = /^src\/(app|modules|platform|shared)(?:\/([^/]+))?/.exec(file);
  if (!m) return { layer: 'other', name: '' };
  return { layer: m[1], name: m[2] ?? '' };
}

const hasUseClient = (/** @type {string} */ src) =>
  /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|\s)*['"]use client['"]/.test(src);
const isServerOnlySource = (/** @type {string} */ src) =>
  /\bimport\s+['"]server-only['"]|from\s+['"]server-only['"]/.test(src);
const isServerOnlyPath = (/** @type {string} */ p) =>
  /(^|\/)server(\.tsx?|\/)/.test(p) && !isTest(p);

/**
 * @param {Record<string, string>} files repo-relative path -> source (only .ts/.tsx/.mjs under src/ and scripts are required)
 * @returns {Violation[]}
 */
export function analyzeBoundaries(files) {
  /** @type {Violation[]} */
  const violations = [];
  const fileSet = new Set(Object.keys(files));
  /** @type {Map<string, string[]>} */
  const graph = new Map();

  for (const [file, source] of Object.entries(files)) {
    if (!/\.(ts|tsx|mjs|js)$/.test(file) || isTest(file)) continue;
    const from = classify(file);
    const deps = [];
    for (const spec of extractSpecifiers(source)) {
      const target = resolveSpecifier(file, spec, fileSet);
      if (target === null) {
        // Unresolved local-looking specifier (e.g. alias typo) is itself a problem; externals are fine.
        if (spec.startsWith('@/'))
          violations.push({ rule: 'RESOLVE', file, message: `cannot resolve ${spec}` });
        continue;
      }
      deps.push(target);
      const to = classify(target);

      // IR-6: the service-role client is confined to platform/** and allow-listed ops-*.ts files.
      if (
        /(^|\/)service-client\.ts$/.test(target) &&
        from.layer !== 'platform' &&
        !/(^|\/)ops-[^/]+\.ts$/.test(file)
      ) {
        violations.push({
          rule: 'IR-6',
          file,
          message: `imports the service-role client (${target})`,
        });
      }

      if (from.layer === 'app') {
        if (to.layer === 'modules' && !/^src\/modules\/[^/]+\/index\.tsx?$/.test(target)) {
          violations.push({
            rule: 'IR-1',
            file,
            message: `app/ may import only module index files, not ${target}`,
          });
        }
      } else if (from.layer === 'modules') {
        if (to.layer === 'app')
          violations.push({
            rule: 'IR-2',
            file,
            message: `modules may not import app/ (${target})`,
          });
        if (
          to.layer === 'modules' &&
          to.name !== from.name &&
          !/^src\/modules\/[^/]+\/index\.tsx?$/.test(target)
        ) {
          violations.push({
            rule: 'IR-2',
            file,
            message: `deep import into module "${to.name}" (${target}); use its index.ts`,
          });
        }
      } else if (from.layer === 'platform') {
        if (to.layer === 'modules' || to.layer === 'app') {
          violations.push({
            rule: 'IR-3',
            file,
            message: `platform/ may import only platform/ and shared/ (${target})`,
          });
        }
      } else if (from.layer === 'shared') {
        if (to.layer !== 'shared') {
          violations.push({
            rule: 'IR-3',
            file,
            message: `shared/ may import only shared/ (${target})`,
          });
        }
      }
    }
    graph.set(file, deps);
  }

  // IR-7: nothing reachable from a 'use client' file may be server-only.
  for (const [file, source] of Object.entries(files)) {
    if (!/\.(tsx?|js|mjs)$/.test(file) || isTest(file) || !hasUseClient(source)) continue;
    /** @type {Map<string, string>} child -> parent for chain reporting */
    const parent = new Map([[file, '']]);
    const queue = [file];
    while (queue.length > 0) {
      const current = /** @type {string} */ (queue.shift());
      const src = files[current] ?? '';
      const chain = () => {
        const out = [];
        for (let c = current; c; c = parent.get(c) ?? '') out.unshift(c);
        return out.join(' -> ');
      };
      if (isServerOnlySource(src) || isServerOnlyPath(current)) {
        violations.push({
          rule: 'IR-7',
          file,
          message: `client bundle reaches a server-only module: ${chain()}`,
        });
        continue;
      }
      if (extractSpecifiers(src).some((s) => s === 'next/headers')) {
        violations.push({
          rule: 'IR-7',
          file,
          message: `client bundle reaches next/headers: ${chain()}`,
        });
        continue;
      }
      for (const dep of graph.get(current) ?? []) {
        if (!parent.has(dep)) {
          parent.set(dep, current);
          queue.push(dep);
        }
      }
    }
  }
  return violations;
}
