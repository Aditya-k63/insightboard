import { NextResponse, type NextRequest } from 'next/server';

import { authenticateApiKey } from '@/lib/api-key-service';
import { jsonError, parseQuery, toErrorResponse } from '@/lib/api-response';
import { getProjectStatsForApiKey, getProjectStatsForUser } from '@/lib/stats';
import { requireSession } from '@/lib/session';
import { statsQuerySchema } from '@/lib/validation';

/**
 * `GET /api/v1/stats?projectId=&metric=&from=&to=`
 *
 * Returns the aggregated read model for a project:
 *  - `timeSeries`  - counts, errors, unique visitors and error rate per bucket
 *  - `topEvents`   - the highest volume event names in the range
 *  - `totals`      - totals for the whole range
 *
 * The caller may authenticate either with a session cookie (dashboard) or
 * with a project scoped API key (server-to-server).
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function extractApiKey(request: NextRequest): string | null {
  const authorization = request.headers.get('authorization');
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    const token = authorization.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const url = new URL(request.url);
  const parsed = parseQuery(statsQuerySchema, url.searchParams);

  if (!parsed.ok) {
    return parsed.response;
  }

  const { projectId, from, to, granularity } = parsed.data;
  const rawKey = extractApiKey(request);

  try {
    if (rawKey) {
      const apiKey = await authenticateApiKey(rawKey);

      if (!apiKey) {
        return jsonError(401, 'unauthorized', 'The API key is invalid or has been revoked');
      }

      const stats = await getProjectStatsForApiKey(apiKey, { projectId, from, to, granularity });
      return NextResponse.json(stats);
    }

    const session = await requireSession();

    const stats = await getProjectStatsForUser(session.user.id, {
      projectId,
      from,
      to,
      granularity,
    });

    return NextResponse.json(stats);
  } catch (error) {
    return toErrorResponse(error);
  }
}
