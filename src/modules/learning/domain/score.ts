import { ok, type AppError, type Result } from '@/shared/contracts';
import { invalid } from './errors';

/** Largest assignment maximum score accepted (API proposal §6). */
export const MAX_SCORE_LIMIT = 99_999.99;

/** Scores are compared as integer hundredths so 0.1 + 0.2 style floating-point drift can never decide a bound. */
export function toHundredths(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-7 ? rounded : null;
}

export const fromHundredths = (hundredths: number): number => hundredths / 100;

/** `field` is the request path used in the validation detail. */
export function parseScoreValue(value: number, field: string): Result<number, AppError> {
  const h = toHundredths(value);
  if (h === null) return invalid('score_precision', field);
  if (h < 0) return invalid('score_out_of_range', field);
  return ok(fromHundredths(h));
}

/** 0 <= score <= max, both exact to two decimals. */
export function assertScoreWithin(score: number, maxScore: number): Result<number, AppError> {
  const parsed = parseScoreValue(score, 'score');
  if (!parsed.ok) return parsed;
  const s = toHundredths(parsed.value);
  const m = toHundredths(maxScore);
  if (s === null || m === null || s > m) return invalid('score_out_of_range', 'score');
  return ok(parsed.value);
}
