import { Granularity as PrismaGranularity } from '@prisma/client';

import {
  bucketStart,
  bucketStepMs,
  computeEventRollups,
  computeVisitorRollups,
  type Granularity,
  type RawEventLike,
} from '@/lib/aggregation';
import { prisma } from '@/lib/db';

/**
 * Rollup builder.
 *
 * The analytics read path never scans the raw `Event` table. Instead the
 * events are folded into pre-aggregated buckets (`EventRollup` /
 * `VisitorRollup`) and the dashboard only ever queries those.
 *
 * Each project + granularity combination keeps a watermark (`RollupState`).
 * Buckets that have already been folded are not re-read, with two exceptions:
 *
 *  1. A small look-back window is always re-processed so events that arrive
 *     slightly late still land in the right bucket.
 *  2. When an event lands in an already rolled up bucket, the ingestion
 *     service sets `reprocessFrom` and the whole affected range is rebuilt.
 */

const LOOKBACK_BUCKETS: Record<Granularity, number> = {
  hour: 2,
  day: 1,
};

export interface RollupResult {
  granularity: Granularity;
  fromBucket: Date;
  toBucket: Date;
  eventsScanned: number;
  eventRollups: number;
  visitorRollups: number;
}

export function toPrismaGranularity(granularity: Granularity): PrismaGranularity {
  return granularity === 'day' ? PrismaGranularity.DAY : PrismaGranularity.HOUR;
}

export function fromPrismaGranularity(granularity: PrismaGranularity): Granularity {
  return granularity === PrismaGranularity.DAY ? 'day' : 'hour';
}

export async function rollupProject(
  projectId: string,
  options: { granularity: Granularity; through?: Date },
): Promise<RollupResult> {
  const granularity = options.granularity;
  const step = bucketStepMs(granularity);
  const prismaGranularity = toPrismaGranularity(granularity);
  const through = options.through ?? new Date();
  const toBucket = bucketStart(through, granularity);
  const untilExclusive = new Date(toBucket.getTime() + step);

  const state = await prisma.rollupState.findUnique({
    where: { projectId_granularity: { projectId, granularity: prismaGranularity } },
  });

  const fromBucket = await resolveFromBucket(projectId, state, toBucket, granularity, step);

  if (fromBucket.getTime() >= toBucket.getTime()) {
    // Nothing new to fold, but the watermark still needs to move forward.
    await writeState(projectId, prismaGranularity, toBucket, state?.reprocessFrom ?? null);
    return {
      granularity,
      fromBucket,
      toBucket,
      eventsScanned: 0,
      eventRollups: 0,
      visitorRollups: 0,
    };
  }

  const events = await prisma.event.findMany({
    where: {
      projectId,
      timestamp: { gte: fromBucket, lt: untilExclusive },
    },
    select: {
      name: true,
      timestamp: true,
      visitorId: true,
      isError: true,
    },
  });

  const rawEvents: RawEventLike[] = events.map((event) => ({
    name: event.name,
    timestamp: event.timestamp,
    visitorId: event.visitorId,
    isError: event.isError,
  }));

  const eventRollups = computeEventRollups(rawEvents, granularity);
  const visitorRollups = computeVisitorRollups(rawEvents, granularity);

  // Delete + recreate keeps the rebuild idempotent and lets Postgres do the
  // bulk insert, instead of issuing one upsert per bucket/event pair.
  await prisma.$transaction([
    prisma.eventRollup.deleteMany({
      where: {
        projectId,
        granularity: prismaGranularity,
        bucket: { gte: fromBucket, lt: untilExclusive },
      },
    }),
    prisma.visitorRollup.deleteMany({
      where: {
        projectId,
        granularity: prismaGranularity,
        bucket: { gte: fromBucket, lt: untilExclusive },
      },
    }),
    prisma.eventRollup.createMany({
      data: eventRollups.map((rollup) => ({
        projectId,
        granularity: prismaGranularity,
        bucket: rollup.bucket,
        eventName: rollup.eventName,
        count: rollup.count,
        errorCount: rollup.errorCount,
        uniqueVisitors: rollup.uniqueVisitors,
      })),
    }),
    prisma.visitorRollup.createMany({
      data: visitorRollups.map((rollup) => ({
        projectId,
        granularity: prismaGranularity,
        bucket: rollup.bucket,
        uniqueVisitors: rollup.uniqueVisitors,
      })),
    }),
  ]);

  await writeState(projectId, prismaGranularity, toBucket, null);

  return {
    granularity,
    fromBucket,
    toBucket,
    eventsScanned: events.length,
    eventRollups: eventRollups.length,
    visitorRollups: visitorRollups.length,
  };
}

async function resolveFromBucket(
  projectId: string,
  state: { lastBucket: Date | null; reprocessFrom: Date | null } | null,
  toBucket: Date,
  granularity: Granularity,
  step: number,
): Promise<Date> {
  const candidates: number[] = [];

  if (state?.lastBucket) {
    candidates.push(state.lastBucket.getTime() - LOOKBACK_BUCKETS[granularity] * step);
  }
  if (state?.reprocessFrom) {
    candidates.push(state.reprocessFrom.getTime());
  }

  if (candidates.length > 0) {
    const earliest = Math.min(...candidates);
    return new Date(Math.min(earliest, toBucket.getTime()));
  }

  const earliestEvent = await prisma.event.findFirst({
    where: { projectId },
    orderBy: { timestamp: 'asc' },
    select: { timestamp: true },
  });

  if (!earliestEvent) {
    return toBucket;
  }

  return new Date(
    Math.min(bucketStart(earliestEvent.timestamp, granularity).getTime(), toBucket.getTime()),
  );
}

async function writeState(
  projectId: string,
  granularity: PrismaGranularity,
  lastBucket: Date,
  reprocessFrom: Date | null,
): Promise<void> {
  await prisma.rollupState.upsert({
    where: { projectId_granularity: { projectId, granularity } },
    create: { projectId, granularity, lastBucket, reprocessFrom },
    update: { lastBucket, reprocessFrom },
  });
}

/**
 * Flags buckets that received events after they had already been rolled up so
 * the next rollup pass rebuilds them.
 */
export async function markDirtyBuckets(projectId: string, dirtyFrom: Date): Promise<void> {
  const states = await prisma.rollupState.findMany({ where: { projectId } });

  for (const state of states) {
    if (!state.lastBucket) continue;
    if (state.lastBucket.getTime() < dirtyFrom.getTime()) continue;

    const next =
      state.reprocessFrom && state.reprocessFrom.getTime() < dirtyFrom.getTime()
        ? state.reprocessFrom
        : dirtyFrom;

    await prisma.rollupState.update({
      where: { id: state.id },
      data: { reprocessFrom: next },
    });
  }
}
