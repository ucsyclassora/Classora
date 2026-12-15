import { describe, expect, it } from 'vitest';
import {
  createSecretBox,
  createSigner,
  fromBase64Url,
  sha256Hex,
  stableStringify,
  timingSafeEqualStrings,
  toBase64Url,
} from './crypto';

const KEY = 'unit-test-key-material-0123456789abcdef';

describe('SecretBox (AES-GCM)', () => {
  it('round-trips and never repeats a ciphertext for the same plaintext', async () => {
    const box = await createSecretBox(KEY);
    const a = await box.encrypt('refresh-token-value');
    const b = await box.encrypt('refresh-token-value');
    expect(a).not.toBe(b);
    expect(a).not.toContain('refresh-token-value');
    expect(await box.decrypt(a)).toBe('refresh-token-value');
  });

  it('rejects tampered ciphertext, a different key and a different key id', async () => {
    const box = await createSecretBox(KEY, 'k1');
    const ct = await box.encrypt('secret');
    const parts = ct.split('.');
    // Flip the first character of the ciphertext part to a DIFFERENT one (deterministic, never a no-op).
    const body = parts[3] ?? '';
    parts[3] = `${body.startsWith('A') ? 'B' : 'A'}${body.slice(1)}`;
    await expect(box.decrypt(parts.join('.'))).rejects.toThrow();
    await expect(
      (await createSecretBox('another-key-material-0123456789abcdef', 'k1')).decrypt(ct),
    ).rejects.toThrow();
    await expect((await createSecretBox(KEY, 'k2')).decrypt(ct)).rejects.toThrow();
    await expect(box.decrypt('garbage')).rejects.toThrow();
  });

  it('refuses weak key material', async () => {
    await expect(createSecretBox('short')).rejects.toThrow();
  });
});

describe('Signer (HMAC)', () => {
  it('verifies its own signatures and rejects tampering or another purpose', async () => {
    const s = await createSigner(KEY, 'state');
    const signed = await s.sign('{"a":1}');
    expect(await s.verify(signed)).toBe('{"a":1}');
    expect(await s.verify(`${signed}x`)).toBeNull();
    expect(
      await s.verify(signed.replace(/^[^.]+/, toBase64Url(new TextEncoder().encode('{"a":2}')))),
    ).toBeNull();
    expect(await (await createSigner(KEY, 'other')).verify(signed)).toBeNull();
    expect(await s.verify('a.b.c')).toBeNull();
  });
});

describe('helpers', () => {
  it('base64url round-trips and rejects invalid input', () => {
    const bytes = new Uint8Array([251, 255, 0, 1, 2, 3]);
    expect(Array.from(fromBase64Url(toBase64Url(bytes)) ?? [])).toEqual(Array.from(bytes));
    expect(fromBase64Url('a+b')).toBeNull();
  });
  it('sha256Hex matches the known vector', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
  it('stableStringify is key-order independent and drops undefined', () => {
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: undefined }] })).toBe(
      stableStringify({ a: [2, { d: 1 }], b: 1 }),
    );
  });
  it('timingSafeEqualStrings', () => {
    expect(timingSafeEqualStrings('abc', 'abc')).toBe(true);
    expect(timingSafeEqualStrings('abc', 'abd')).toBe(false);
    expect(timingSafeEqualStrings('abc', 'ab')).toBe(false);
  });
});
