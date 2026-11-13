import { NextResponse, type NextRequest } from 'next/server';

import { revokeApiKey } from '@/lib/api-key-service';
import { jsonError, toErrorResponse } from '@/lib/api-response';
import { requireSession } from '@/lib/session';

/**
 * `DELETE /api/v1/keys/:keyId?projectId=` - revoke a key.
 *
 * Revocation is a soft delete (`revokedAt`): the audit trail keeps the key
 * record, but the key can no longer authenticate.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(
  request: NextRequest,
  { params }: { params: { keyId: string } },
): Promise<NextResponse> {
  try {
    const session = await requireSession();
    const projectId = request.nextUrl.searchParams.get('projectId');

    if (!projectId) {
      return jsonError(400, 'validation_error', 'projectId is required');
    }

    const key = await revokeApiKey(session.user.id, projectId, params.keyId);
    return NextResponse.json({ key });
  } catch (error) {
    return toErrorResponse(error);
  }
}
