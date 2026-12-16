/**
 * Log/audit redaction (SYSTEM_ARCHITECTURE.md §6). Redacts by KEY NAME and by VALUE SHAPE.
 * Never logs: authorization, cookies, passwords, tokens, client secrets, upload session URIs,
 * message/note bodies, Drive file IDs.
 */
export const REDACTED = '[redacted]';

const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|authorization|cookie|api_?key|session_?uri|upload_?url|service_?role|private_?key|code_?verifier|drive_?file_?id)/i;
const SENSITIVE_EXACT = new Set([
  'body',
  'message_body',
  'messagebody',
  'note_body',
  'notebody',
  'email',
  'pwd',
  'jwt',
]);

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_EXACT.has(key.toLowerCase()) || SENSITIVE_KEY_PATTERN.test(key);
}

const BEARER = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_LIKE = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const DRIVE_UPLOAD_URL = /https:\/\/www\.googleapis\.com\/upload\/drive[^\s"']*/gi;
const DRIVE_FILE_URL = /https:\/\/(?:drive|docs)\.google\.com\/[^\s"']*/gi;

export function redactString(value: string): string {
  return value
    .replace(BEARER, `Bearer ${REDACTED}`)
    .replace(JWT_LIKE, REDACTED)
    .replace(DRIVE_UPLOAD_URL, REDACTED)
    .replace(DRIVE_FILE_URL, REDACTED);
}

const MAX_DEPTH = 6;

export function redactValue(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') {
    return typeof value === 'function' || typeof value === 'symbol' ? undefined : value;
  }
  if (depth >= MAX_DEPTH) return '[max-depth]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (value instanceof Error) return errorSummary(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => redactValue(v, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k) ? REDACTED : redactValue(v, depth + 1, seen);
  }
  return out;
}

/** Error summary without stack traces or causes (those may carry secrets / SQL). */
export function errorSummary(error: unknown): { name: string; message: string } {
  if (error instanceof Error)
    return { name: error.name, message: redactString(error.message).slice(0, 500) };
  return { name: 'NonError', message: redactString(String(error)).slice(0, 500) };
}
