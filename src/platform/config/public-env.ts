import { z } from 'zod';

// Browser-safe half of the configuration. It must never mention a server-only variable NAME: this module is
// what client bundles import (scripts/check-client-bundle.mjs fails the build otherwise).
/** Env values that are still the documented placeholders are rejected: fail fast, never run half-configured. */
const PLACEHOLDER = /(YOUR_|REPLACE_|CHANGE_ME|<[^>]+>)/i;
export const emptyToUndefined = (v: unknown): unknown =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;
export const notPlaceholder = (v: string): boolean => !PLACEHOLDER.test(v);

export const requiredString = (min: number) =>
  z
    .string({ required_error: 'is required' })
    .min(min, `must be at least ${String(min)} characters`)
    .refine(notPlaceholder, 'still contains a placeholder value');

export const PublicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z
    .string()
    .url()
    .refine(notPlaceholder, 'still contains a placeholder value'),
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .url()
    .refine(notPlaceholder, 'still contains a placeholder value'),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: requiredString(20),
});
export type PublicEnv = z.infer<typeof PublicEnvSchema>;

export type EnvSource = Readonly<Record<string, string | undefined>>;

export class EnvValidationError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`Invalid environment configuration:\n - ${issues.join('\n - ')}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

export const toIssues = (error: z.ZodError): string[] =>
  error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);

export function parsePublicEnv(source: EnvSource): PublicEnv {
  const r = PublicEnvSchema.safeParse(source);
  if (!r.success) throw new EnvValidationError(toIssues(r.error));
  return r.data;
}
