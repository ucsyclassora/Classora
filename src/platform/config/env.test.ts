import { describe, expect, it } from 'vitest';
import { EnvValidationError, getDriveStatus, parsePublicEnv, parseServerEnv } from './env';

const KEY20 = 'k'.repeat(24);
const valid = {
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: `anon-${KEY20}`,
  SUPABASE_SERVICE_ROLE_KEY: `svc-${KEY20}`,
};

describe('env validation', () => {
  it('accepts a complete local configuration and defaults LOG_LEVEL', () => {
    const env = parseServerEnv(valid);
    expect(env.LOG_LEVEL).toBe('info');
    expect(getDriveStatus(env)).toBe('disabled');
  });

  it('fails fast on missing values and never echoes values in the message', () => {
    try {
      parseServerEnv({ ...valid, SUPABASE_SERVICE_ROLE_KEY: undefined });
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(EnvValidationError);
      expect((e as Error).message).toContain('SUPABASE_SERVICE_ROLE_KEY');
      expect((e as Error).message.includes(KEY20)).toBe(false);
    }
  });

  it('rejects documented placeholder values', () => {
    expect(() =>
      parsePublicEnv({
        ...valid,
        NEXT_PUBLIC_SUPABASE_URL: 'https://YOUR_PROJECT_REF.supabase.co',
      }),
    ).toThrow();
    expect(() =>
      parseServerEnv({ ...valid, SUPABASE_SERVICE_ROLE_KEY: 'REPLACE_LOCALLY_NEVER_COMMIT' }),
    ).toThrow();
  });

  it('treats empty optional variables as unset', () => {
    const env = parseServerEnv({ ...valid, GOOGLE_CLIENT_ID: '', CRON_SECRET: '', LOG_LEVEL: '' });
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(env.CRON_SECRET).toBeUndefined();
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('requires a strong CRON_SECRET when set', () => {
    expect(() => parseServerEnv({ ...valid, CRON_SECRET: 'short' })).toThrow();
    expect(parseServerEnv({ ...valid, CRON_SECRET: 'c'.repeat(32) }).CRON_SECRET).toBe(
      'c'.repeat(32),
    );
  });

  it('Drive config is all-or-nothing and stays disabled until fully configured', () => {
    expect(() => parseServerEnv({ ...valid, GOOGLE_CLIENT_ID: 'id' })).toThrow();
    const full = parseServerEnv({
      ...valid,
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/v1/drive/connect/callback',
      GOOGLE_DRIVE_ROOT_FOLDER_ID: 'root',
      GOOGLE_TOKEN_ENCRYPTION_KEY: 'e'.repeat(32),
    });
    expect(getDriveStatus(full)).toBe('configured');
  });

  it('public env never requires the service-role key', () => {
    const { SUPABASE_SERVICE_ROLE_KEY: _omit, ...publicOnly } = valid;
    expect(parsePublicEnv(publicOnly).NEXT_PUBLIC_APP_URL).toBe('http://localhost:3000');
  });
});
