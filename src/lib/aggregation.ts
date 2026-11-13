/**
 * Pure aggregation primitives.
 *
 * Everything in this module is side-effect free and operates on plain data so
 * the analytics maths can be unit tested without a database. The service layer
 * (`src/lib/stats.ts`) is responsible for turning rows into these shapes.
 */

export type Granularity = 'hour' | 'day';

export const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;
export const MILLISECONDS_PER_DAY = 24 * MILLISECONDS_PER_HOUR;

export interface RawEventLike {
  name: string;
  timestamp: Date;
  visitorId: string;
  isError: boolean;
}

export interface EventRollupDraft {
  bucket: Date;
  eventName: string;
  count: number;
  errorCount: number;
  uniqueVisitors: number;
}

export interface VisitorRollupDraft {
  bucket: Date;
  uniqueVisitors: number;
}

export interface TimeSeriesPoint {
  /** ISO-8601 timestamp of the bucket start. */
  bucket: string;
  count: number;
  errorCount: number;
  uniqueVisitors: number;
  /** Error rate in the 0..1 range. */
  errorRate: number;
}

export interface TopEvent {
  name: string;
  count: number;
  errorCount: number;
  /** Exact distinct visitors over the range. */
  uniqueVisitors: number;
  errorRate: number;
  /** Fraction of all events in the range, 0..1. */
  share: number;
}

export interface StatsTotals {
  events: number;
  errors: number;
  /** Distinct visitors over the whole range. */
  uniqueVisitors: number;
  errorRate: number;
}

/** Rounds to 4 decimals so percentages are stable across platforms. */
export function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Truncates a timestamp to the start of its bucket, always in UTC. */
export function bucketStart(timestamp: Date, granularity: Granularity): Date {
  const date = new Date(timestamp.getTime());
  if (granularity === 'day') {
    date.setUTCHours(0, 0, 0, 0);
  } else {
    date.setUTCMinutes(0, 0, 0);
  }
  return date;
}

export function bucketStepMs(granularity: Granularity): number {
  return granularity === 'day' ? MILLISECONDS_PER_DAY : MILLISECONDS_PER_HOUR;
}

/** Every bucket start between `from` and `to`, inclusive. */
export function enumerateBuckets(from: Date, to: Date, granularity: Granularity): Date[] {
  const step = bucketStepMs(granularity);
  const start = bucketStart(from, granularity).getTime();
  const end = bucketStart(to, granularity).getTime();
  const buckets: Date[] = [];

  for (let cursor = start; cursor <= end; cursor += step) {
    buckets.push(new Date(cursor));
  }

  return buckets;
}

interface MutableEventRollup {
  bucket: Date;
  eventName: string;
  count: number;
  errorCount: number;
  visitors: Set<string>;
}

/**
 * Groups raw events into (bucket, eventName) aggregates.
 *
 * Unique visitors are counted per (bucket, eventName) pair - a visitor that
 * fires the same event twice in a bucket only counts once. The project level
 * unique visitor series is computed separately by `computeVisitorRollups`
 * because summing per-event uniques would double count.
 */
export function computeEventRollups(
  events: readonly RawEventLike[],
  granularity: Granularity,
): EventRollupDraft[] {
  const buckets = new Map<string, MutableEventRollup>();

  for (const event of events) {
    const bucket = bucketStart(event.timestamp, granularity);
    const key = `${bucket.getTime()}::${event.name}`;
    let row = buckets.get(key);

    if (!row) {
      row = { bucket, eventName: event.name, count: 0, errorCount: 0, visitors: new Set<string>() };
      buckets.set(key, row);
    }

    row.count += 1;
    if (event.isError) row.errorCount += 1;
    row.visitors.add(event.visitorId);
  }

  return [...buckets.values()]
    .map((row) => ({
      bucket: row.bucket,
      eventName: row.eventName,
      count: row.count,
      errorCount: row.errorCount,
      uniqueVisitors: row.visitors.size,
    }))
    .sort(
      (a, b) => a.bucket.getTime() - b.bucket.getTime() || a.eventName.localeCompare(b.eventName),
    );
}

/** Distinct visitors per bucket across *all* event names. */
export function computeVisitorRollups(
  events: readonly RawEventLike[],
  granularity: Granularity,
): VisitorRollupDraft[] {
  const visitorsByBucket = new Map<number, Set<string>>();

  for (const event of events) {
    const bucket = bucketStart(event.timestamp, granularity);
    const key = bucket.getTime();
    let visitors = visitorsByBucket.get(key);

    if (!visitors) {
      visitors = new Set<string>();
      visitorsByBucket.set(key, visitors);
    }

    visitors.add(event.visitorId);
  }

  return [...visitorsByBucket.entries()]
    .map(([bucket, visitors]) => ({ bucket: new Date(bucket), uniqueVisitors: visitors.size }))
    .sort((a, b) => a.bucket.getTime() - b.bucket.getTime());
}

/**
 * Builds a dense time series: buckets without data are emitted as zeroes so
 * charts never render misleading gaps.
 */
export function buildTimeSeries(
  buckets: readonly Date[],
  eventRollups: readonly EventRollupDraft[],
  visitorRollups: readonly VisitorRollupDraft[],
): TimeSeriesPoint[] {
  const countsByBucket = new Map<number, { count: number; errorCount: number }>();
  const visitorsByBucket = new Map<number, number>();

  for (const rollup of eventRollups) {
    const key = rollup.bucket.getTime();
    const current = countsByBucket.get(key);
    if (current) {
      current.count += rollup.count;
      current.errorCount += rollup.errorCount;
    } else {
      countsByBucket.set(key, { count: rollup.count, errorCount: rollup.errorCount });
    }
  }

  for (const rollup of visitorRollups) {
    const key = rollup.bucket.getTime();
    visitorsByBucket.set(key, Math.max(visitorsByBucket.get(key) ?? 0, rollup.uniqueVisitors));
  }

  return buckets.map((bucket) => {
    const key = bucket.getTime();
    const counts = countsByBucket.get(key) ?? { count: 0, errorCount: 0 };
    const uniqueVisitors = visitorsByBucket.get(key) ?? 0;

    return {
      bucket: bucket.toISOString(),
      count: counts.count,
      errorCount: counts.errorCount,
      uniqueVisitors,
      errorRate: computeErrorRate(counts.errorCount, counts.count),
    };
  });
}

/**
 * Event totals across the whole range, ranked by volume.
 *
 * `uniqueVisitors` is intentionally left at 0 here: distinct counts are not
 * additive across buckets, so they are resolved separately and merged with
 * `attachUniqueVisitorCounts`.
 */
export function buildTopEvents(eventRollups: readonly EventRollupDraft[], limit = 10): TopEvent[] {
  const totals = new Map<string, { count: number; errorCount: number }>();

  for (const rollup of eventRollups) {
    const current = totals.get(rollup.eventName);
    if (current) {
      current.count += rollup.count;
      current.errorCount += rollup.errorCount;
    } else {
      totals.set(rollup.eventName, { count: rollup.count, errorCount: rollup.errorCount });
    }
  }

  const grandTotal = [...totals.values()].reduce((sum, row) => sum + row.count, 0);

  const events = [...totals.entries()]
    .map(([name, row]) => ({
      name,
      count: row.count,
      errorCount: row.errorCount,
      uniqueVisitors: 0,
      errorRate: computeErrorRate(row.errorCount, row.count),
      share: grandTotal === 0 ? 0 : round4(row.count / grandTotal),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return events.slice(0, Math.max(0, limit));
}

/** Merges exact per-event distinct visitor counts into the ranked list. */
export function attachUniqueVisitorCounts(
  topEvents: readonly TopEvent[],
  countsByEventName: ReadonlyMap<string, number>,
): TopEvent[] {
  return topEvents.map((event) => ({
    ...event,
    uniqueVisitors: countsByEventName.get(event.name) ?? 0,
  }));
}

export function computeErrorRate(errorCount: number, total: number): number {
  if (total <= 0) return 0;
  return round4(errorCount / total);
}

/**
 * `uniqueVisitors` is passed in because a range level distinct count cannot be
 * derived from per-bucket rollups without double counting repeat visitors.
 */
export function computeTotals(
  timeSeries: readonly TimeSeriesPoint[],
  uniqueVisitors: number,
): StatsTotals {
  const events = timeSeries.reduce((sum, point) => sum + point.count, 0);
  const errors = timeSeries.reduce((sum, point) => sum + point.errorCount, 0);

  return {
    events,
    errors,
    uniqueVisitors,
    errorRate: computeErrorRate(errors, events),
  };
}

/** Picks the granularity that yields a readable number of chart points. */
export function chooseGranularity(from: Date, to: Date): Granularity {
  const spanMs = to.getTime() - from.getTime();
  return spanMs > 3 * MILLISECONDS_PER_DAY ? 'day' : 'hour';
}
