import { NextResponse, type NextRequest } from 'next/server';

import { createApiKey, listApiKeys } from '@/lib/api-key-service';
import { jsonError, parseWithSchema, toErrorResponse } from '@/lib/api-response';
import { requireSession } from '@/lib/session';
import { createApiKeySchema } from '@/lib/validation';

/**
 * `POST /api/v1/keys` - create a project scoped API key.
 * `GET  /api/v1/keys?projectId=` - list the keys of a project.
 *
 * The plaintext key is returned exactly once, in the create response.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireSession();

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return jsonError(400, 'invalid_json', 'The request body must be valid JSON');
    }

    const parsed = parseWithSchema(createApiKeySchema, payload);
    if (!parsed.ok) {
      return parsed.response;
    }

    const created = await createApiKey(session.user.id, parsed.data.projectId, parsed.data.name);

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireSession();
    const projectId = request.nextUrl.searchParams.get('projectId');

    if (!projectId) {
      return jsonError(400, 'validation_error', 'projectId is required');
    }

    const keys = await listApiKeys(session.user.id, projectId);
    return NextResponse.json({ keys });
  } catch (error) {
    return toErrorResponse(error);
  }
}
