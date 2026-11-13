import { NextResponse } from 'next/server';

import { prisma } from '@/lib/db';
import { checkServerEnv } from '@/lib/env';

/**
 * `GET /api/health` - liveness and readiness probe.
 *
 * Used by the Docker health check and by the CI job that waits for the
 * database before running the end-to-end suite. It reports *which* variable is
 * missing so a misconfigured deployment is easy to diagnose.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const env = checkServerEnv();

  if (!env.ok) {
    return NextResponse.json(
      { status: 'misconfigured', environment: env.message },
      { status: 503 },
    );
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: 'ok', database: 'up' });
  } catch {
    return NextResponse.json({ status: 'degraded', database: 'down' }, { status: 503 });
  }
}
