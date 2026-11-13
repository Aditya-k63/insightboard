import { describe, expect, it } from 'vitest';

import {
  attachUniqueVisitorCounts,
  bucketStart,
  buildTimeSeries,
  buildTopEvents,
  chooseGranularity,
  computeErrorRate,
  computeEventRollups,
  computeTotals,
  computeVisitorRollups,
  enumerateBuckets,
  round4,
  type RawEventLike,
} from '@/lib/aggregation';

const BASE = new Date('2026-03-01T00:00:00.000Z');

function event(name: string, timestamp: string, visitorId: string, isError = false): RawEventLike {
  return { name, timestamp: new Date(timestamp), visitorId, isError };
}

describe('bucketStart', () => {
  it('truncates to the start of the hour in UTC', () => {
    const bucket = bucketStart(new Date('2026-03-01T13:47:52.123Z'), 'hour');

    expect(bucket.toISOString()).toBe('2026-03-01T13:00:00.000Z');
  });

  it('truncates to the start of the day in UTC', () => {
    const bucket = bucketStart(new Date('2026-03-01T13:47:52.123Z'), 'day');

    expect(bucket.toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });
});

describe('enumerateBuckets', () => {
  it('returns every hour between two timestamps', () => {
    const buckets = enumerateBuckets(
      new Date('2026-03-01T00:15:00.000Z'),
      new Date('2026-03-01T03:30:00.000Z'),
      'hour',
    );

    expect(buckets).toHaveLength(4);
    expect(buckets[0]?.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(buckets[3]?.toISOString()).toBe('2026-03-01T03:00:00.000Z');
  });

  it('returns every day between two timestamps', () => {
    const buckets = enumerateBuckets(
      new Date('2026-03-01T10:00:00.000Z'),
      new Date('2026-03-04T10:00:00.000Z'),
      'day',
    );

    expect(buckets).toHaveLength(4);
  });

  it('returns a single bucket when from and to fall in the same bucket', () => {
    const buckets = enumerateBuckets(BASE, new Date('2026-03-01T00:30:00.000Z'), 'hour');

    expect(buckets).toHaveLength(1);
  });
});

describe('computeEventRollups', () => {
  it('groups events by bucket and name', () => {
    const rollups = computeEventRollups(
      [
        event('page_view', '2026-03-01T00:10:00.000Z', 'v1'),
        event('page_view', '2026-03-01T00:20:00.000Z', 'v2'),
        event('click', '2026-03-01T00:30:00.000Z', 'v1'),
      ],
      'hour',
    );

    expect(rollups).toHaveLength(2);

    const pageViews = rollups.find((rollup) => rollup.eventName === 'page_view');
    expect(pageViews?.count).toBe(2);
    expect(pageViews?.uniqueVisitors).toBe(2);
  });

  it('counts a repeat visitor once inside a bucket', () => {
    const rollups = computeEventRollups(
      [
        event('click', '2026-03-01T00:10:00.000Z', 'v1'),
        event('click', '2026-03-01T00:20:00.000Z', 'v1'),
      ],
      'hour',
    );

    expect(rollups[0]?.count).toBe(2);
    expect(rollups[0]?.uniqueVisitors).toBe(1);
  });

  it('separates the error count from the total count', () => {
    const rollups = computeEventRollups(
      [
        event('checkout', '2026-03-01T00:10:00.000Z', 'v1', true),
        event('checkout', '2026-03-01T00:20:00.000Z', 'v2'),
      ],
      'hour',
    );

    expect(rollups[0]?.count).toBe(2);
    expect(rollups[0]?.errorCount).toBe(1);
  });

  it('returns an empty array for no events', () => {
    expect(computeEventRollups([], 'hour')).toEqual([]);
  });
});

describe('computeVisitorRollups', () => {
  it('counts distinct visitors per bucket across all event names', () => {
    const rollups = computeVisitorRollups(
      [
        event('page_view', '2026-03-01T00:10:00.000Z', 'v1'),
        event('click', '2026-03-01T00:20:00.000Z', 'v1'),
        event('click', '2026-03-01T00:30:00.000Z', 'v2'),
      ],
      'hour',
    );

    expect(rollups).toHaveLength(1);
    expect(rollups[0]?.uniqueVisitors).toBe(2);
  });

  it('counts the same visitor again in a later bucket', () => {
    const rollups = computeVisitorRollups(
      [
        event('page_view', '2026-03-01T00:10:00.000Z', 'v1'),
        event('page_view', '2026-03-01T01:10:00.000Z', 'v1'),
      ],
      'hour',
    );

    expect(rollups).toHaveLength(2);
    expect(rollups.every((rollup) => rollup.uniqueVisitors === 1)).toBe(true);
  });
});

describe('buildTimeSeries', () => {
  it('emits a dense series including empty buckets', () => {
    const buckets = enumerateBuckets(
      new Date('2026-03-01T00:00:00.000Z'),
      new Date('2026-03-01T02:00:00.000Z'),
      'hour',
    );

    const series = buildTimeSeries(
      buckets,
      computeEventRollups([event('page_view', '2026-03-01T00:30:00.000Z', 'v1', true)], 'hour'),
      computeVisitorRollups([event('page_view', '2026-03-01T00:30:00.000Z', 'v1')], 'hour'),
    );

    expect(series).toHaveLength(3);
    expect(series[0]?.count).toBe(1);
    expect(series[0]?.errorCount).toBe(1);
    expect(series[0]?.errorRate).toBe(1);
    expect(series[0]?.uniqueVisitors).toBe(1);
    expect(series[1]?.count).toBe(0);
    expect(series[1]?.errorRate).toBe(0);
    expect(series[2]?.uniqueVisitors).toBe(0);
  });
});

describe('buildTopEvents', () => {
  const rollups = computeEventRollups(
    [
      event('page_view', '2026-03-01T00:10:00.000Z', 'v1'),
      event('page_view', '2026-03-01T01:10:00.000Z', 'v2'),
      event('click', '2026-03-01T01:20:00.000Z', 'v1'),
      event('error_shown', '2026-03-01T01:30:00.000Z', 'v3', true),
    ],
    'hour',
  );

  it('ranks the events by volume', () => {
    const top = buildTopEvents(rollups);

    expect(top.map((event) => event.name)).toEqual(['page_view', 'click', 'error_shown']);
    expect(top[0]?.count).toBe(2);
  });

  it('computes the share of the total volume', () => {
    const top = buildTopEvents(rollups);

    expect(top[0]?.share).toBe(0.5);
    expect(top[1]?.share).toBe(0.25);
  });

  it('respects the limit', () => {
    expect(buildTopEvents(rollups, 2)).toHaveLength(2);
  });

  it('merges exact visitor counts after ranking', () => {
    const top = buildTopEvents(rollups);
    const merged = attachUniqueVisitorCounts(top, new Map([['page_view', 7]]));

    expect(merged[0]?.uniqueVisitors).toBe(7);
    expect(merged[1]?.uniqueVisitors).toBe(0);
  });
});

describe('computeErrorRate', () => {
  it('returns the ratio of errors', () => {
    expect(computeErrorRate(5, 100)).toBe(0.05);
  });

  it('returns zero when there are no events', () => {
    expect(computeErrorRate(0, 0)).toBe(0);
    expect(computeErrorRate(3, 0)).toBe(0);
  });
});

describe('computeTotals', () => {
  it('sums the series and uses the supplied distinct visitor count', () => {
    const buckets = enumerateBuckets(
      new Date('2026-03-01T00:00:00.000Z'),
      new Date('2026-03-01T01:00:00.000Z'),
      'hour',
    );
    const series = buildTimeSeries(
      buckets,
      computeEventRollups(
        [
          event('a', '2026-03-01T00:10:00.000Z', 'v1'),
          event('b', '2026-03-01T00:20:00.000Z', 'v1', true),
          event('c', '2026-03-01T01:10:00.000Z', 'v2'),
        ],
        'hour',
      ),
      [],
    );

    const totals = computeTotals(series, 42);

    expect(totals.events).toBe(3);
    expect(totals.errors).toBe(1);
    expect(totals.uniqueVisitors).toBe(42);
    expect(totals.errorRate).toBe(0.3333);
  });
});

describe('chooseGranularity', () => {
  it('uses hourly buckets for short ranges and daily buckets for long ranges', () => {
    expect(
      chooseGranularity(new Date('2026-03-01T00:00:00Z'), new Date('2026-03-01T06:00:00Z')),
    ).toBe('hour');
    expect(
      chooseGranularity(new Date('2026-03-01T00:00:00Z'), new Date('2026-03-08T00:00:00Z')),
    ).toBe('day');
  });
});

describe('round4', () => {
  it('rounds to four decimals', () => {
    expect(round4(1 / 3)).toBe(0.3333);
    expect(round4(2)).toBe(2);
  });
});
