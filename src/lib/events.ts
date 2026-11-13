import type { Prisma } from '@prisma/client';

import { bucketStart } from '@/lib/aggregation';
import { prisma } from '@/lib/db';
import { markDirtyBuckets } from '@/lib/rollup';
import { classifyEvent, type IncomingEvent, type JsonObject } from '@/lib/validation';

/**
 * Event ingestion.
 *
 * The API key is resolved by the route handler; by the time a batch reaches
 * this module the project is already known and authorised.
 */

export const INSERT_CHUNK_SIZE = 500;

export const ANONYMOUS_VISITOR = 'anonymous';

export interface IngestError {
  index: number;
  message: string;
}

export interface IngestResult {
  accepted: number;
  rejected: number;
  errors: IngestError[];
}

export interface IngestOptions {
  /** Injected in tests / scripts so ingestion can be timestamped deterministically. */
  now?: Date;
}

export async function ingestEvents(
  projectId: string,
  events: readonly IncomingEvent[],
  options: IngestOptions = {},
): Promise<IngestResult> {
  if (events.length === 0) {
    return { accepted: 0, rejected: 0, errors: [] };
  }

  const now = options.now ?? new Date();
  const rows = events.map((event) => ({
    projectId,
    name: event.name,
    properties: toPrismaJson(event.properties ?? {}),
    visitorId: event.visitorId ?? ANONYMOUS_VISITOR,
    sessionId: event.sessionId ?? null,
    isError: classifyEvent(event.name, event.properties ?? {}),
    timestamp: event.timestamp ?? now,
  }));

  for (let index = 0; index < rows.length; index += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(index, index + INSERT_CHUNK_SIZE);
    await prisma.event.createMany({ data: chunk });
  }

  // An event that lands in a bucket that was already folded needs that
  // bucket rebuilt, otherwise the dashboard would silently under-report.
  const earliest = rows.reduce(
    (min, row) => (row.timestamp.getTime() < min.getTime() ? row.timestamp : min),
    rows[0]?.timestamp ?? now,
  );
  const dirtyFrom = bucketStart(earliest, 'hour');
  await markDirtyBuckets(projectId, dirtyFrom);

  return { accepted: rows.length, rejected: 0, errors: [] };
}

/**
 * Prisma's JSON input type does not accept `undefined` inside objects, while
 * the validation schema allows a property to be explicitly `null`. This keeps
 * the cast in a single, documented place.
 */
function toPrismaJson(properties: JsonObject): Prisma.InputJsonValue {
  return properties as unknown as Prisma.InputJsonValue;
}
