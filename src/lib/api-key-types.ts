/**
 * Shared API key types.
 *
 * Kept in a server-free module so client components can import the types
 * without pulling the Prisma client into the browser bundle.
 */

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  maskedKey: string;
  status: 'active' | 'revoked';
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedApiKey {
  apiKey: ApiKeySummary;
  /** Full plaintext key. This is the only time it is ever returned. */
  plaintext: string;
}
