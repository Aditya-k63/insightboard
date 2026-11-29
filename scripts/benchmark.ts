import { bucketStart } from '@/lib/aggregation';
import { prisma } from '@/lib/db';
import { ingestEvents } from '@/lib/events';
import { rollupProject } from '@/lib/rollup';
import type { IncomingEvent } from '@/lib/validation';

/**
 * Read-path and ingestion benchmark.
 *
 * The dashboard claims that pre-aggregated rollups are cheaper than scanning
 * the raw event table. This script measures that claim instead of asserting
 * it, at two data volumes:
 *
 *  - the seeded project (~10k events), which shows where the two approaches
 *    are roughly equivalent;
 *  - a synthetic project (`BENCHMARK_SCALE_EVENTS`, 200k by default) that
 *    shows where the rollup starts to pay off.
 *
 * For each project it times:
 *
 *  1. `rollup`    - the two rollup queries the stats endpoint issues.
 *  2. `dashboard` - the full read path: rollups + exact distinct visitors
 *                   + the recent-events feed.
 *  3. `raw`       - one SQL statement that computes the same per-bucket
 *                   counts, error counts and distinct visitors directly
 *                   from `Event` (what the app would do without rollups).
 *
 * It then measures end-to-end `ingestEvents` throughput against a throwaway
 * project. Every temporary project is deleted afterwards.
 *
 * Run with `npm run benchmark`. Set `BENCHMARK_SCALE_EVENTS=0` to skip the
 * synthetic phase, or lower it on a slow machine.
 */

const ITERATIONS = 25;
const WARMUP_ITERATIONS = 5;
const INGEST_EVENTS = 5_000;
const RANGE_DAYS = 30;
const SCALE_EVENTS = Number(process.env.BENCHMARK_SCALE_EVENTS ?? 200_000);
const INSERT_CHUNK_SIZE = 5_000;

interface Summary {
  p50: number;
  p95: number;
  mean: number;
}

interface SuiteResult {
  label: string;
  eventCount: number;
  /** Rows the measured range actually matches; guards against a bogus run. */
  matchedEvents: number;
  rollup: Summary;
  dashboard: Summary;
  raw: Summary;
}

interface RawAggregateRow {
  bucket: Date;
  event_name: string;
  count: number;
  error_count: number;
  unique_visitors: number;
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function summarize(samples: readonly number[]): Summary {
  const sorted = [...samples].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    mean: sorted.length === 0 ? 0 : total / sorted.length,
  };
}

async function measure(task: () => Promise<unknown>): Promise<number[]> {
  for (let index = 0; index < WARMUP_ITERATIONS; index += 1) {
    await task();
  }

  const samples: number[] = [];
  for (let index = 0; index < ITERATIONS; index += 1) {
    const started = performance.now();
    await task();
    samples.push(performance.now() - started);
  }
  return samples;
}

/** The busiest seeded project, which is the worst case for a raw scan. */
async function pickProject(): Promise<{ id: string; name: string; eventCount: number }> {
  const project = await prisma.project.findFirst({
    orderBy: { events: { _count: 'desc' } },
    select: { id: true, name: true, _count: { select: { events: true } } },
  });

  if (!project) {
    throw new Error('No projects found. Run `npm run db:seed` first.');
  }

  return { id: project.id, name: project.name, eventCount: project._count.events };
}

function lastDays(days: number): { from: Date; to: Date } {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from, to };
}

async function readRollups(projectId: string, from: Date, to: Date): Promise<void> {
  const fromBucket = bucketStart(from, 'hour');
  const toBucket = bucketStart(to, 'hour');

  await Promise.all([
    prisma.eventRollup.findMany({
      where: {
        projectId,
        granularity: 'HOUR',
        bucket: { gte: fromBucket, lte: toBucket },
      },
      select: {
        bucket: true,
        eventName: true,
        count: true,
        errorCount: true,
        uniqueVisitors: true,
      },
      orderBy: [{ bucket: 'asc' }, { eventName: 'asc' }],
    }),
    prisma.visitorRollup.findMany({
      where: {
        projectId,
        granularity: 'HOUR',
        bucket: { gte: fromBucket, lte: toBucket },
      },
      select: { bucket: true, uniqueVisitors: true },
      orderBy: { bucket: 'asc' },
    }),
  ]);
}

/**
 * Mirrors `loadProjectStats`: rollups plus the two raw queries that cannot be
 * answered from rollups (exact distinct visitors, recent events).
 */
async function readDashboard(projectId: string, from: Date, to: Date): Promise<void> {
  await readRollups(projectId, from, to);

  await Promise.all([
    prisma.event.groupBy({
      by: ['visitorId'],
      where: { projectId, timestamp: { gte: from, lte: to } },
    }),
    prisma.event.findMany({
      where: { projectId },
      orderBy: { timestamp: 'desc' },
      take: 25,
      select: {
        id: true,
        name: true,
        timestamp: true,
        visitorId: true,
        sessionId: true,
        isError: true,
        properties: true,
      },
    }),
  ]);
}

/** The same numbers computed directly from raw events, with no rollups. */
async function aggregateRaw(projectId: string, from: Date, to: Date): Promise<void> {
  await prisma.$queryRaw<RawAggregateRow[]>`
    SELECT
      date_trunc('hour', "timestamp") AS bucket,
      "name" AS event_name,
      COUNT(*)::int AS count,
      COUNT(*) FILTER (WHERE "isError")::int AS error_count,
      COUNT(DISTINCT "visitorId")::int AS unique_visitors
    FROM "Event"
    WHERE "projectId" = ${projectId}
      AND "timestamp" >= ${from}
      AND "timestamp" <= ${to}
    GROUP BY 1, 2
    ORDER BY 1, 2
  `;
}

async function runSuite(
  label: string,
  projectId: string,
  eventCount: number,
  from: Date,
  to: Date,
): Promise<SuiteResult> {
  const matchedEvents = await prisma.event.count({
    where: { projectId, timestamp: { gte: from, lte: to } },
  });

  const rollup = summarize(await measure(() => readRollups(projectId, from, to)));
  const dashboard = summarize(await measure(() => readDashboard(projectId, from, to)));
  const raw = summarize(await measure(() => aggregateRaw(projectId, from, to)));
  return { label, eventCount, matchedEvents, rollup, dashboard, raw };
}

function formatMs(value: number): string {
  return `${value.toFixed(2)} ms`;
}

function printSuite(result: SuiteResult): void {
  const speedup = result.raw.p50 / result.rollup.p50;
  console.log(`### ${result.label} — ${result.eventCount.toLocaleString()} events`);
  console.log('');
  console.log(
    `Range matched ${result.matchedEvents.toLocaleString()} of ${result.eventCount.toLocaleString()} events.`,
  );
  console.log('');
  console.log('| Path | p50 | p95 | Mean |');
  console.log('| --- | ---: | ---: | ---: |');
  console.log(
    `| Rollup reads (stats endpoint) | ${formatMs(result.rollup.p50)} | ${formatMs(result.rollup.p95)} | ${formatMs(result.rollup.mean)} |`,
  );
  console.log(
    `| Full dashboard read path | ${formatMs(result.dashboard.p50)} | ${formatMs(result.dashboard.p95)} | ${formatMs(result.dashboard.mean)} |`,
  );
  console.log(
    `| Raw aggregation (no rollups) | ${formatMs(result.raw.p50)} | ${formatMs(result.raw.p95)} | ${formatMs(result.raw.mean)} |`,
  );
  console.log('');
  console.log(`Rollup reads vs raw aggregation (p50): **${speedup.toFixed(1)}x**`);
  console.log('');
}

function buildEvents(count: number): IncomingEvent[] {
  const now = Date.now();
  const names = ['page_view', 'signup', 'purchase', 'error', 'search'];
  return Array.from({ length: count }, (_, index) => ({
    name: names[index % names.length] ?? 'page_view',
    visitorId: `bench-visitor-${index % 500}`,
    sessionId: `bench-session-${index % 1_000}`,
    timestamp: new Date(now - (index % 3_600_000)),
    properties: { source: 'benchmark' },
  }));
}

async function measureIngestion(): Promise<{ eventsPerSecond: number; elapsedMs: number }> {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) {
    throw new Error('No workspace found. Run `npm run db:seed` first.');
  }

  const project = await prisma.project.create({
    data: {
      workspaceId: workspace.id,
      name: 'Benchmark (temporary)',
      slug: `benchmark-ingest-${Date.now()}`,
    },
    select: { id: true },
  });

  try {
    const events = buildEvents(INGEST_EVENTS);
    const started = performance.now();
    const result = await ingestEvents(project.id, events);
    const elapsedMs = performance.now() - started;

    if (result.accepted !== INGEST_EVENTS) {
      throw new Error(`Expected ${INGEST_EVENTS} accepted events, got ${result.accepted}`);
    }

    return { eventsPerSecond: INGEST_EVENTS / (elapsedMs / 1000), elapsedMs };
  } finally {
    // Cascades remove the events, rollups, state and keys.
    await prisma.project.delete({ where: { id: project.id } });
  }
}

/**
 * A temporary project with a realistic spread of events, inserted with bulk
 * `createMany` so the setup time stays in seconds rather than minutes.
 */
async function createScaleProject(
  eventCount: number,
  from: Date,
  to: Date,
): Promise<{ id: string }> {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) {
    throw new Error('No workspace found. Run `npm run db:seed` first.');
  }

  const project = await prisma.project.create({
    data: {
      workspaceId: workspace.id,
      name: 'Benchmark scale (temporary)',
      slug: `benchmark-scale-${Date.now()}`,
    },
    select: { id: true },
  });

  const span = to.getTime() - from.getTime();
  const names = ['page_view', 'signup', 'purchase', 'error', 'search'];
  const visitorPool = 50_000;

  for (let start = 0; start < eventCount; start += INSERT_CHUNK_SIZE) {
    const end = Math.min(start + INSERT_CHUNK_SIZE, eventCount);
    const data = Array.from({ length: end - start }, (_, offset) => {
      const index = start + offset;
      return {
        projectId: project.id,
        name: names[index % names.length] ?? 'page_view',
        visitorId: `scale-visitor-${index % visitorPool}`,
        sessionId: `scale-session-${index % 100_000}`,
        isError: index % 97 === 0,
        timestamp: new Date(from.getTime() + Math.floor((index / eventCount) * span)),
        properties: { source: 'benchmark' },
      };
    });
    await prisma.event.createMany({ data });
  }

  return project;
}

async function main(): Promise<void> {
  const { from, to } = lastDays(RANGE_DAYS);

  const seeded = await pickProject();
  const seededSuite = await runSuite(seeded.name, seeded.id, seeded.eventCount, from, to);
  printSuite(seededSuite);

  if (SCALE_EVENTS > 0) {
    const scaleProject = await createScaleProject(SCALE_EVENTS, from, to);
    try {
      await rollupProject(scaleProject.id, { granularity: 'hour', through: to });
      await rollupProject(scaleProject.id, { granularity: 'day', through: to });
      const scaleSuite = await runSuite(
        'Synthetic scale project',
        scaleProject.id,
        SCALE_EVENTS,
        from,
        to,
      );
      printSuite(scaleSuite);
    } finally {
      await prisma.project.delete({ where: { id: scaleProject.id } });
    }
  }

  const ingestion = await measureIngestion();
  console.log(
    `Ingestion: ${INGEST_EVENTS.toLocaleString()} events in ${formatMs(ingestion.elapsedMs)} (${Math.round(ingestion.eventsPerSecond).toLocaleString()} events/s)`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
