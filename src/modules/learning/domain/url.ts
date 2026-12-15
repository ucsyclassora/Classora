import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { issueMessageKey, type LearningIssue } from './errors';

export const MAX_URL_LENGTH = 2048;

const reject = (issue: LearningIssue): Result<never, AppError> =>
  err(appError('VALIDATION_FAILED', issueMessageKey(issue), { details: [{ path: 'url', issue }] }));

const IPV4_LIKE = /^\d{1,3}(\.\d{1,3}){3}$/;
const FORBIDDEN_SUFFIXES = [
  '.local',
  '.localhost',
  '.internal',
  '.localdomain',
  '.home',
  '.lan',
  '.corp',
] as const;
// eslint-disable-next-line no-control-regex -- detecting whitespace / control characters is the purpose
const WHITESPACE_OR_CONTROL = /[\u0000-\u0020\u007F-\u009F]/u;

export interface ValidatedResourceUrl {
  /** Normalized absolute URL (what is stored and linked). */
  readonly url: string;
  /** Host shown next to the link so a user sees where they are going. */
  readonly host: string;
}

/**
 * External lesson-resource URL rules (API proposal §4.2; Shared contract: https only).
 * The module NEVER fetches the URL server-side, so there is no SSRF surface; these rules stop the stored
 * value from being an unsafe scheme, a credential carrier or an internal-network address.
 */
export function validateResourceUrl(input: string): Result<ValidatedResourceUrl, AppError> {
  if (input.length > MAX_URL_LENGTH) return reject('url_length');
  if (WHITESPACE_OR_CONTROL.test(input)) return reject('url_invalid');
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return reject('url_invalid');
  }
  if (parsed.protocol !== 'https:') return reject('url_scheme');
  if (parsed.username !== '' || parsed.password !== '') return reject('url_credentials');
  const host = parsed.hostname.toLowerCase();
  // IPv6 literals appear bracketed; the WHATWG parser also canonicalizes hex/octal IPv4 into dotted form.
  if (host.startsWith('[') || host.includes(':') || IPV4_LIKE.test(host)) return reject('url_host');
  if (host === 'localhost' || !host.includes('.')) return reject('url_host');
  if (FORBIDDEN_SUFFIXES.some((s) => host.endsWith(s))) return reject('url_host');
  if (parsed.href.length > MAX_URL_LENGTH) return reject('url_length');
  return ok({ url: parsed.href, host });
}
