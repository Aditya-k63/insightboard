import { NextResponse, type NextRequest } from 'next/server';

import { authenticateApiKey } from '@/lib/api-key-service';
import { jsonError } from '@/lib/api-response';
import { ingestEvents, type IngestError } from '@/lib/events';
import { eventBatchSchema, incomingEventSchema, type IncomingEvent } from '@/lib/validation';

/**
 * `POST /api/v1/events`
 *
 * Accepts a batch of analytics events authenticated by a project scoped API
 * key. The response is `202 Accepted` with the number of events that were
 * stored and the number that failed validation.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function extractApiKey(request: NextRequest): string | null {
  const authorization = request.headers.get('authorization');
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    const token = authorization.slice(7).trim();
    return token.length > 0 ? token : null;
  }

  const headerKey = request.headers.get('x-api-key');
  return headerKey && headerKey.trim().length > 0 ? headerKey.trim() : null;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawKey = extractApiKey(request);

  if (!rawKey) {
    return jsonError(
      401,
      'unauthorized',
      'Provide an API key via the Authorization: Bearer header or the X-API-Key header',
    );
  }

  const apiKey = await authenticateApiKey(rawKey);
  if (!apiKey) {
    return jsonError(401, 'unauthorized', 'The API key is invalid or has been revoked');
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError(400, 'invalid_json', 'The request body must be valid JSON');
  }

  // Both `{ "events": [...] }` and a bare array are accepted.
  const normalized = Array.isArray(payload) ? { events: payload } : payload;
  const envelope = eventBatchSchema.safeParse(normalized);

  if (!envelope.success) {
    return jsonError(
      400,
      'validation_error',
      'Request validation failed',
      envelope.error.flatten(),
    );
  }

  const accepted: IncomingEvent[] = [];
  const errors: IngestError[] = [];

  envelope.data.events.forEach((raw, index) => {
    const result = incomingEventSchema.safeParse(raw);

    if (result.success) {
      accepted.push(result.data);
      return;
    }

    errors.push({
      index,
      message: result.error.issues
        .map((issue) => `${issue.path.join('.') || 'event'}: ${issue.message}`)
        .join('; '),
    });
  });

  if (accepted.length > 0) {
    await ingestEvents(apiKey.projectId, accepted);
  }

  return NextResponse.json(
    {
      accepted: accepted.length,
      rejected: errors.length,
      errors,
    },
    { status: 202 },
  );
}
