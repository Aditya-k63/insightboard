import { chooseGranularity, type Granularity } from '@/lib/aggregation';

/**
 * Date range handling for the dashboard filters.
 *
 * The dashboard only offers preset ranges, but the API also accepts explicit
 * `from`/`to` timestamps. Both are normalised here.
 */

export const DATE_RANGE_KEYS = ['24h', '7d', '30d', '90d'] as const;

export type DateRangeKey = (typeof DATE_RANGE_KEYS)[number];

export interface DateRange {
  key: DateRangeKey;
  from: Date;
  to: Date;
  granularity: Granularity;
}

const RANGE_DURATIONS: Record<DateRangeKey, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  '90d': 90 * 24 * 60 * 60 * 1000,
};

export const DEFAULT_RANGE: DateRangeKey = '7d';

export function isDateRangeKey(value: string | undefined): value is DateRangeKey {
  return DATE_RANGE_KEYS.includes(value as DateRangeKey);
}

export function resolveDateRange(
  params: { range?: string; from?: string; to?: string },
  now: Date = new Date(),
): DateRange {
  const key = isDateRangeKey(params.range) ? params.range : DEFAULT_RANGE;
  const to = now;
  const from = new Date(now.getTime() - RANGE_DURATIONS[key]);

  return { key, from, to, granularity: chooseGranularity(from, to) };
}

export function describeDateRange(range: DateRange): string {
  const format = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });

  return `${format.format(range.from)} → ${format.format(range.to)} UTC`;
}
