import { prisma } from '@/lib/db';
import type { ApiKeySummary, CreatedApiKey } from '@/lib/api-key-types';
import { generateApiKey, maskApiKey, parseApiKey, verifyApiKey } from '@/lib/keys';
import { prismaTenancyRepository } from '@/lib/repositories/tenancy-repository';
import { assertProjectAccess } from '@/lib/tenancy';

/**
 * API key lifecycle: create -> use -> revoke.
 *
 * The plaintext key exists only in the response of the create call. The
 * database keeps a lookup prefix plus the SHA-256 digest of the secret half,
 * so the secret can never be recovered from the database.
 */

export type { ApiKeySummary, CreatedApiKey };

export interface AuthenticatedApiKey {
  keyId: string;
  projectId: string;
}

export async function createApiKey(
  userId: string,
  projectId: string,
  name: string,
): Promise<CreatedApiKey> {
  await assertProjectAccess(prismaTenancyRepository, userId, projectId);

  const generated = generateApiKey();

  const record = await prisma.apiKey.create({
    data: {
      projectId,
      name,
      prefix: generated.prefix,
      secretHash: generated.secretHash,
    },
    select: {
      id: true,
      name: true,
      prefix: true,
      createdAt: true,
      lastUsedAt: true,
      revokedAt: true,
    },
  });

  return {
    apiKey: toSummary(record),
    plaintext: generated.plaintext,
  };
}

export async function listApiKeys(userId: string, projectId: string): Promise<ApiKeySummary[]> {
  await assertProjectAccess(prismaTenancyRepository, userId, projectId);

  const records = await prisma.apiKey.findMany({
    where: { projectId },
    select: {
      id: true,
      name: true,
      prefix: true,
      createdAt: true,
      lastUsedAt: true,
      revokedAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  return records.map(toSummary);
}

export async function revokeApiKey(
  userId: string,
  projectId: string,
  keyId: string,
): Promise<ApiKeySummary> {
  await assertProjectAccess(prismaTenancyRepository, userId, projectId);

  const existing = await prisma.apiKey.findFirst({
    where: { id: keyId, projectId },
    select: { id: true },
  });

  if (!existing) {
    throw new Error('API key not found');
  }

  const record = await prisma.apiKey.update({
    where: { id: keyId },
    data: { revokedAt: new Date() },
    select: {
      id: true,
      name: true,
      prefix: true,
      createdAt: true,
      lastUsedAt: true,
      revokedAt: true,
    },
  });

  return toSummary(record);
}

/**
 * Resolves an incoming API key to the project it may write to.
 *
 * The lookup is done by prefix (a unique index) and the secret is compared in
 * constant time, so neither the database nor the response time reveals
 * anything about the secret half.
 */
export async function authenticateApiKey(rawKey: string): Promise<AuthenticatedApiKey | null> {
  const parsed = parseApiKey(rawKey);
  if (!parsed) return null;

  const record = await prisma.apiKey.findUnique({
    where: { prefix: parsed.prefix },
    select: { id: true, projectId: true, prefix: true, secretHash: true, revokedAt: true },
  });

  if (!record) return null;
  if (record.revokedAt) return null;
  if (!verifyApiKey(rawKey, { prefix: record.prefix, secretHash: record.secretHash })) return null;

  // Usage tracking is best-effort: a failure here must not fail the request.
  void prisma.apiKey
    .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);

  return { keyId: record.id, projectId: record.projectId };
}

function toSummary(record: {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}): ApiKeySummary {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    maskedKey: maskApiKey(record.prefix),
    status: record.revokedAt ? 'revoked' : 'active',
    createdAt: record.createdAt.toISOString(),
    lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
    revokedAt: record.revokedAt?.toISOString() ?? null,
  };
}
