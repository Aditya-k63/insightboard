import {
  attachUniqueVisitorCounts,
  buildTimeSeries,
  buildTopEvents,
  bucketStart,
  chooseGranularity,
  computeTotals,
  enumerateBuckets,
  type Granularity,
  type StatsTotals,
  type TimeSeriesPoint,
  type TopEvent,
} from '@/lib/aggregation';
import { prisma } from '@/lib/db';
import { prismaTenancyRepository } from '@/lib/repositories/tenancy-repository';
import { rollupProject, toPrismaGranularity } from '@/lib/rollup';
import { assertProjectAccess, AuthorizationError, NotFoundError } from '@/lib/tenancy';
import type { JsonObject } from '@/lib/validation';

export const TOP_EVENTS_LIMIT = 10;
export const RECENT_EVENTS_LIMIT = 25;

export interface RecentEvent {
  id: string;
  name: string;
  timestamp: string;
  visitorId: string;
  sessionId: string | null;
  isError: boolean;
  properties: JsonObject | null;
}

export interface ProjectStats {
  project: {
    id: string;
    name: string;
    workspaceId: string;
    workspaceName: string;
  };
  range: {
    from: string;
    to: string;
    granularity: Granularity;
  };
  totals: StatsTotals;
  timeSeries: TimeSeriesPoint[];
  topEvents: TopEvent[];
  recentEvents: RecentEvent[];
}

export interface StatsParams {
  projectId: string;
  from: Date;
  to: Date;
  granularity?: Granularity;
}

interface ProjectInfo {
  id: string;
  name: string;
  workspaceId: string;
  workspaceName: string;
}

/**
 * Single entry point for the analytics read model.
 *
 * The dashboard (server components) and the public stats API both go through
 * here, which keeps the tenancy check and the rollup refresh in one place.
 */
export async function getProjectStatsForUser(
  userId: string,
  params: StatsParams,
): Promise<ProjectStats> {
  const access = await assertProjectAccess(prismaTenancyRepository, userId, params.projectId);

  return loadProjectStats(params, {
    id: access.projectId,
    name: access.projectName,
    workspaceId: access.workspaceId,
    workspaceName: access.workspaceName,
  });
}

/**
 * API key variant. The key is bound to a project, so it can only ever read
 * that project - a mismatch is rejected before any data is touched.
 */
export async function getProjectStatsForApiKey(
  apiKey: { projectId: string },
  params: StatsParams,
): Promise<ProjectStats> {
  if (apiKey.projectId !== params.projectId) {
    throw new AuthorizationError('This API key is not scoped to the requested project');
  }

  const project = await prisma.project.findUnique({
    where: { id: params.projectId },
    select: { id: true, name: true, workspaceId: true, workspace: { select: { name: true } } },
  });

  if (!project) {
    throw new NotFoundError('Project not found');
  }

  return loadProjectStats(params, {
    id: project.id,
    name: project.name,
    workspaceId: project.workspaceId,
    workspaceName: project.workspace.name,
  });
}

async function loadProjectStats(params: StatsParams, info: ProjectInfo): Promise<ProjectStats> {
  const { from, to } = params;
  const granularity = params.granularity ?? chooseGranularity(from, to);

  // Keep the rollups warm before reading them. `through` is capped at "now"
  // so a future dated query does not try to fold empty buckets.
  const now = new Date();
  await rollupProject(params.projectId, {
    granularity,
    through: to.getTime() > now.getTime() ? to : now,
  });

  const prismaGranularity = toPrismaGranularity(granularity);
  const fromBucket = bucketStart(from, granularity);
  const toBucket = bucketStart(to, granularity);

  const [eventRollups, visitorRollups] = await Promise.all([
    prisma.eventRollup.findMany({
      where: {
        projectId: params.projectId,
        granularity: prismaGranularity,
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
        projectId: params.projectId,
        granularity: prismaGranularity,
        bucket: { gte: fromBucket, lte: toBucket },
      },
      select: { bucket: true, uniqueVisitors: true },
      orderBy: { bucket: 'asc' },
    }),
  ]);

  const buckets = enumerateBuckets(from, to, granularity);
  const timeSeries = buildTimeSeries(buckets, eventRollups, visitorRollups);

  const rankedEvents = buildTopEvents(eventRollups, TOP_EVENTS_LIMIT);
  const topEvents = await attachExactVisitorCounts(params.projectId, rankedEvents, from, to);

  const uniqueVisitors = await countDistinctVisitors(params.projectId, from, to);
  const totals = computeTotals(timeSeries, uniqueVisitors);
  const recentEvents = await loadRecentEvents(params.projectId);

  return {
    project: {
      id: info.id,
      name: info.name,
      workspaceId: info.workspaceId,
      workspaceName: info.workspaceName,
    },
    range: {
      from: from.toISOString(),
      to: to.toISOString(),
      granularity,
    },
    totals,
    timeSeries,
    topEvents,
    recentEvents,
  };
}

/**
 * Distinct visitors over the whole range.
 *
 * A distinct count cannot be reconstructed from per-bucket rollups (a visitor
 * active in three buckets would be counted three times), so this is the one
 * place where the raw event table is queried directly. It is served by the
 * `(projectId, visitorId)` index.
 */
async function countDistinctVisitors(projectId: string, from: Date, to: Date): Promise<number> {
  const groups = await prisma.event.groupBy({
    by: ['visitorId'],
    where: { projectId, timestamp: { gte: from, lte: to } },
  });

  return groups.length;
}

/**
 * Exact distinct visitors per event name for the ranked list.
 *
 * Only the top-N event names are resolved, which bounds the number of raw
 * rows the GROUP BY has to touch.
 */
async function attachExactVisitorCounts(
  projectId: string,
  rankedEvents: readonly TopEvent[],
  from: Date,
  to: Date,
): Promise<TopEvent[]> {
  if (rankedEvents.length === 0) return [];

  const names = rankedEvents.map((event) => event.name);
  const rows = await prisma.event.groupBy({
    by: ['name', 'visitorId'],
    where: { projectId, name: { in: names }, timestamp: { gte: from, lte: to } },
  });

  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.name, (counts.get(row.name) ?? 0) + 1);
  }

  return attachUniqueVisitorCounts(rankedEvents, counts);
}

async function loadRecentEvents(projectId: string): Promise<RecentEvent[]> {
  const events = await prisma.event.findMany({
    where: { projectId },
    orderBy: { timestamp: 'desc' },
    take: RECENT_EVENTS_LIMIT,
    select: {
      id: true,
      name: true,
      timestamp: true,
      visitorId: true,
      sessionId: true,
      isError: true,
      properties: true,
    },
  });

  return events.map((event) => ({
    id: event.id,
    name: event.name,
    timestamp: event.timestamp.toISOString(),
    visitorId: event.visitorId,
    sessionId: event.sessionId,
    isError: event.isError,
    properties: (event.properties as JsonObject | null) ?? null,
  }));
}
