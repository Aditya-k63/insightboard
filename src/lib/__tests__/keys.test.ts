import { describe, expect, it } from 'vitest';

import {
  constantTimeEqual,
  generateApiKey,
  hashApiSecret,
  maskApiKey,
  parseApiKey,
  verifyApiKey,
  API_KEY_NAMESPACE,
} from '@/lib/keys';

describe('generateApiKey', () => {
  it('produces a key with the expected shape', () => {
    const key = generateApiKey();

    expect(key.plaintext.startsWith(`${API_KEY_NAMESPACE}_`)).toBe(true);
    // The secret is base64url, so it may contain underscores itself - the
    // format is therefore checked with a pattern, not by splitting.
    expect(key.plaintext).toMatch(/^ib_live_[a-f0-9]{12}_[A-Za-z0-9_-]+$/);
    expect(key.prefix).toMatch(/^ib_live_[a-f0-9]{12}$/);
  });

  it('never stores the plaintext key', () => {
    const key = generateApiKey();

    expect(key.secretHash).not.toContain(key.plaintext);
    expect(key.secretHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('generates a different key every time', () => {
    const first = generateApiKey();
    const second = generateApiKey();

    expect(first.plaintext).not.toBe(second.plaintext);
    expect(first.prefix).not.toBe(second.prefix);
  });
});

describe('hashApiSecret', () => {
  it('is deterministic', () => {
    expect(hashApiSecret('super-secret')).toBe(hashApiSecret('super-secret'));
  });

  it('produces a different digest for a different secret', () => {
    expect(hashApiSecret('a')).not.toBe(hashApiSecret('b'));
  });
});

describe('parseApiKey', () => {
  it('splits a well formed key into its prefix and secret', () => {
    const key = generateApiKey();
    const parsed = parseApiKey(key.plaintext);

    expect(parsed).not.toBeNull();
    expect(parsed?.prefix).toBe(key.prefix);
  });

  it('rejects malformed keys', () => {
    expect(parseApiKey('')).toBeNull();
    expect(parseApiKey('not-a-key')).toBeNull();
    expect(parseApiKey('ib_live_short_secret')).toBeNull();
    expect(parseApiKey('ib_live_zzzzzzzzzzzz_secret')).toBeNull();
    expect(parseApiKey('xx_live_a1b2c3d4e5f6_secret')).toBeNull();
  });
});

describe('verifyApiKey', () => {
  it('accepts the key that was generated', () => {
    const key = generateApiKey();

    expect(verifyApiKey(key.plaintext, { prefix: key.prefix, secretHash: key.secretHash })).toBe(
      true,
    );
  });

  it('rejects a key with a tampered secret', () => {
    const key = generateApiKey();
    const tampered = `${key.prefix}_${'a'.repeat(43)}`;

    expect(verifyApiKey(tampered, { prefix: key.prefix, secretHash: key.secretHash })).toBe(false);
  });

  it('rejects a key that belongs to a different prefix', () => {
    const key = generateApiKey();
    const other = generateApiKey();

    expect(verifyApiKey(other.plaintext, { prefix: key.prefix, secretHash: key.secretHash })).toBe(
      false,
    );
  });

  it('rejects garbage input', () => {
    expect(verifyApiKey('garbage', { prefix: 'ib_live_a', secretHash: 'x' })).toBe(false);
  });
});

describe('constantTimeEqual', () => {
  it('compares equal strings', () => {
    expect(constantTimeEqual('abcdef', 'abcdef')).toBe(true);
  });

  it('rejects different strings and different lengths', () => {
    expect(constantTimeEqual('abcdef', 'abcdeg')).toBe(false);
    expect(constantTimeEqual('abcdef', 'abcde')).toBe(false);
  });
});

describe('maskApiKey', () => {
  it('keeps the prefix visible and hides the secret', () => {
    const key = generateApiKey();
    const masked = maskApiKey(key.prefix);

    expect(masked.startsWith(key.prefix)).toBe(true);
    expect(masked).not.toBe(key.prefix);
  });
});
