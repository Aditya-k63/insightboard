import { PrismaClient } from '@prisma/client';

/**
 * PrismaClient caches its connection pool on the client instance. Next.js
 * hot-reloads server modules in development, which would otherwise open a new
 * pool on every save until Postgres refuses connections.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
