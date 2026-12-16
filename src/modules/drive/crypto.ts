/**
 * Isomorphic crypto helpers built on Web Crypto (`globalThis.crypto`), so no Node-only import can leak into a
 * client bundle through a module index. Secrets are ALWAYS passed in by the caller (composition root); this
 * module never reads `process.env` and never logs key material.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Copy into a fresh ArrayBuffer-backed view so it satisfies Web Crypto's `BufferSource` typing. */
const buf = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return buf(encoder.encode(text));
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const padded =
    text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? utf8(data) : buf(data);
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function randomUuid(): string {
  return crypto.randomUUID();
}

/** Constant-time comparison for equal-length strings; unequal lengths fail fast (length is not secret). */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Deterministic JSON (sorted keys, `undefined` dropped) so equal values always hash equally. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export const sha256OfJson = (value: unknown): Promise<string> => sha256Hex(stableStringify(value));

const MIN_KEY_MATERIAL_LENGTH = 32;

async function deriveBits(keyMaterial: string, info: string): Promise<Uint8Array<ArrayBuffer>> {
  if (keyMaterial.length < MIN_KEY_MATERIAL_LENGTH) throw new Error('key material too short');
  const base = await crypto.subtle.importKey('raw', utf8(keyMaterial), 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: utf8('classora.drive.v1'), info: utf8(info) },
    base,
    256,
  );
  return new Uint8Array(bits);
}

/** Authenticated encryption for secrets at rest (refresh tokens, upload session URIs). */
export interface SecretBox {
  /** Identifies the key version (envelope-encryption rotation). */
  readonly keyId: string;
  encrypt(plaintext: string): Promise<string>;
  /** Throws on a wrong key, tampering or an unknown key id. */
  decrypt(ciphertext: string): Promise<string>;
}

export async function createSecretBox(keyMaterial: string, keyId = 'k1'): Promise<SecretBox> {
  const raw = await deriveBits(keyMaterial, `secretbox:${keyId}`);
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    keyId,
    async encrypt(plaintext) {
      const iv = randomBytes(12);
      const aad = utf8(keyId);
      const ct = new Uint8Array(
        await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: aad },
          key,
          utf8(plaintext),
        ),
      );
      return `sb1.${keyId}.${toBase64Url(iv)}.${toBase64Url(ct)}`;
    },
    async decrypt(ciphertext) {
      const [version, id, ivPart, ctPart, ...rest] = ciphertext.split('.');
      if (
        version !== 'sb1' ||
        id !== keyId ||
        ivPart === undefined ||
        ctPart === undefined ||
        rest.length > 0
      ) {
        throw new Error('unsupported ciphertext');
      }
      const iv = fromBase64Url(ivPart);
      const ct = fromBase64Url(ctPart);
      if (iv === null || ct === null) throw new Error('malformed ciphertext');
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: utf8(keyId) },
        key,
        ct,
      );
      return decoder.decode(plain);
    },
  };
}

/** HMAC-SHA256 signer/verifier for short-lived signed values (OAuth state cookie). */
export interface Signer {
  sign(payload: string): Promise<string>;
  /** Returns the payload when the signature is valid, otherwise null. */
  verify(signed: string): Promise<string | null>;
}

export async function createSigner(keyMaterial: string, purpose: string): Promise<Signer> {
  const raw = await deriveBits(keyMaterial, `signer:${purpose}`);
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const mac = async (payload: string): Promise<string> =>
    toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(payload))));
  return {
    async sign(payload) {
      return `${toBase64Url(utf8(payload))}.${await mac(payload)}`;
    },
    async verify(signed) {
      const [body, sig, ...rest] = signed.split('.');
      if (body === undefined || sig === undefined || rest.length > 0) return null;
      const bytes = fromBase64Url(body);
      if (bytes === null) return null;
      const payload = decoder.decode(bytes);
      return timingSafeEqualStrings(await mac(payload), sig) ? payload : null;
    },
  };
}
