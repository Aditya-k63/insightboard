import { NextResponse } from 'next/server';
import { ZodError, type ZodSchema } from 'zod';

import { AuthorizationError, NotFoundError, UnauthorizedError } from '@/lib/tenancy';

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): NextResponse<ApiErrorBody> {
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
    },
  };

  return NextResponse.json(body, { status });
}

/**
 * Parses a payload with a Zod schema and converts the failure into a
 * structured 400 response instead of a stack trace.
 */
export function parseWithSchema<T>(
  schema: ZodSchema<T>,
  payload: unknown,
): { ok: true; data: T } | { ok: false; response: NextResponse<ApiErrorBody> } {
  const result = schema.safeParse(payload);

  if (!result.success) {
    return {
      ok: false,
      response: jsonError(
        400,
        'validation_error',
        'Request validation failed',
        result.error.flatten(),
      ),
    };
  }

  return { ok: true, data: result.data };
}

export function parseQuery<T>(
  schema: ZodSchema<T>,
  params: URLSearchParams,
): { ok: true; data: T } | { ok: false; response: NextResponse<ApiErrorBody> } {
  const raw: Record<string, string> = {};
  params.forEach((value, key) => {
    raw[key] = value;
  });

  return parseWithSchema(schema, raw);
}

/** Maps a thrown error to the right HTTP status code. */
export function toErrorResponse(error: unknown): NextResponse<ApiErrorBody> {
  if (error instanceof ZodError) {
    return jsonError(400, 'validation_error', 'Request validation failed', error.flatten());
  }

  if (error instanceof UnauthorizedError) {
    return jsonError(401, 'unauthorized', error.message);
  }

  if (error instanceof AuthorizationError) {
    return jsonError(403, 'forbidden', error.message);
  }

  if (error instanceof NotFoundError) {
    return jsonError(404, 'not_found', error.message);
  }

  console.error('[api] unhandled error', error);
  return jsonError(500, 'internal_error', 'Something went wrong');
}
