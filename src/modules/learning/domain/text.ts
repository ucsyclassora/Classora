/**
 * Text hygiene for user-authored content (Burmese + English): NFC-normalize, reject NUL and other control
 * characters (newline, carriage return and tab are allowed). Interior whitespace is never trimmed.
 * Zawgyi is not converted: the UI shows a Unicode-only hint (D3-34).
 */
// eslint-disable-next-line no-control-regex -- the point of this expression is to detect control characters
const FORBIDDEN_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u;

export const hasForbiddenControlCharacters = (value: string): boolean =>
  FORBIDDEN_CONTROL.test(value);

export const normalizeText = (value: string): string => value.normalize('NFC');
