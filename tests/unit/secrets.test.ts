import { describe, expect, it } from 'vitest';
import { scanForSecrets } from '../../scripts/lib/secrets.mjs';

const rules = (f: Record<string, string>): string[] => scanForSecrets(f).map((x) => x.rule);

describe('secret scanner', () => {
  it('flags committed env files but allows .env.example', () => {
    expect(rules({ '.env.local': 'A=b' })).toContain('ENV-FILE');
    expect(
      rules({ '.env.example': 'SUPABASE_SERVICE_ROLE_KEY=REPLACE_LOCALLY_NEVER_COMMIT' }),
    ).toEqual([]);
  });
  it('flags real-looking credentials', () => {
    const jwt = [
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
      'eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoic3VwYWJhc2UifQ',
      'c2lnbmF0dXJlc2lnbmF0dXJlc2lnbg',
    ].join('.');
    expect(rules({ 'src/a.ts': `const k = '${jwt}';` })).toContain('JWT');
    expect(rules({ 'src/a.ts': `const k = 'GOCSPX-${'a'.repeat(24)}';` })).toContain(
      'GOOGLE-SECRET',
    );
    expect(rules({ 'k.txt': '-----BEGIN PRIVATE KEY-----' })).toContain('PRIVATE-KEY');
    expect(rules({ 'x.env': `SUPABASE_SERVICE_ROLE_KEY=${'z'.repeat(30)}` })).toContain(
      'ENV-VALUE',
    );
  });
  it('flags secret-looking NEXT_PUBLIC names and service-key references outside platform', () => {
    expect(rules({ 'a.txt': 'NEXT_PUBLIC_SERVICE_KEY=1' })).toContain('PUBLIC-SECRET-NAME');
    expect(rules({ 'src/modules/x/a.ts': 'process.env.SUPABASE_SERVICE_ROLE_KEY' })).toContain(
      'SERVICE-KEY-REF',
    );
    expect(rules({ 'src/platform/config/env.ts': 'SUPABASE_SERVICE_ROLE_KEY' })).toEqual([]);
  });
});
