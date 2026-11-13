import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * API key format: `ib_live_<publicId>_<secret>`
 *
 * - `publicId` is a random, non-secret identifier used as the database lookup
 *   key. It is safe to display in the UI.
 * - `secret` is 32 random bytes. Only its SHA-256 digest is persisted, so a
 *   database leak cannot be replayed against the ingestion API.
 */

export const API_KEY_NAMESPACE = 'ib_live';
const PUBLIC_ID_BYTES = 6; // 12 hex characters
const SECRET_BYTES = 32;

export interface GeneratedApiKey {
  /** Full plaintext key. Returned to the caller exactly once. */
  plaintext: string;
  /** Non-secret prefix persisted for lookups. */
  prefix: string;
  /** SHA-256 hex digest of the secret half. */
  secretHash: string;
}

export interface ParsedApiKey {
  prefix: string;
  secret: string;
}

export interface StoredApiKey {
  prefix: string;
  secretHash: string;
}

export function generateApiKey(): GeneratedApiKey {
  const publicId = randomBytes(PUBLIC_ID_BYTES).toString('hex');
  const secret = randomBytes(SECRET_BYTES).toString('base64url');
  const prefix = `${API_KEY_NAMESPACE}_${publicId}`;
  const plaintext = `${prefix}_${secret}`;

  return { plaintext, prefix, secretHash: hashApiSecret(secret) };
}

/**
 * Only the secret half is hashed. Hashing the full key would also work, but
 * splitting the key keeps the prefix usable as a unique index.
 */
export function hashApiSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/**
 * The public id is a fixed shape, so the key is parsed with a regular
 * expression instead of splitting on `_`: the base64url secret may itself
 * contain underscores.
 */
const API_KEY_PATTERN = new RegExp(`^${API_KEY_NAMESPACE}_([a-f0-9]{12})_(.+)$`);

export function parseApiKey(raw: string): ParsedApiKey | null {
  const match = API_KEY_PATTERN.exec(raw);
  if (!match) return null;

  const [, publicId, secret] = match;
  if (!publicId || !secret) return null;

  return { prefix: `${API_KEY_NAMESPACE}_${publicId}`, secret };
}

/**
 * Constant-time comparison of the supplied secret against the stored digest.
 * A plain `===` would leak the digest through response timing.
 */
export function verifyApiKey(raw: string, stored: StoredApiKey): boolean {
  const parsed = parseApiKey(raw);
  if (!parsed) return false;
  if (parsed.prefix !== stored.prefix) return false;

  return constantTimeEqual(hashApiSecret(parsed.secret), stored.secretHash);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, 'utf8');
  const bufferB = Buffer.from(b, 'utf8');
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

/** Masked representation for lists, e.g. `ib_live_a1b2c3d4...`. */
export function maskApiKey(prefix: string): string {
  return `${prefix}${'•'.repeat(6)}`;
}
