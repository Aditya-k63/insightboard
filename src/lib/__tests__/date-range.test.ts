import { describe, expect, it } from 'vitest';

import {
  DEFAULT_RANGE,
  describeDateRange,
  isDateRangeKey,
  resolveDateRange,
} from '@/lib/date-range';

const NOW = new Date('2026-03-15T12:00:00.000Z');

describe('resolveDateRange', () => {
  it('defaults to the last 7 days', () => {
    const range = resolveDateRange({}, NOW);

    expect(range.key).toBe(DEFAULT_RANGE);
    expect(range.to.toISOString()).toBe('2026-03-15T12:00:00.000Z');
    expect(range.from.toISOString()).toBe('2026-03-08T12:00:00.000Z');
  });

  it('resolves the last 24 hours with hourly granularity', () => {
    const range = resolveDateRange({ range: '24h' }, NOW);

    expect(range.key).toBe('24h');
    expect(range.from.toISOString()).toBe('2026-03-14T12:00:00.000Z');
    expect(range.granularity).toBe('hour');
  });

  it('resolves the last 30 days with daily granularity', () => {
    const range = resolveDateRange({ range: '30d' }, NOW);

    expect(range.key).toBe('30d');
    expect(range.from.toISOString()).toBe('2026-02-13T12:00:00.000Z');
    expect(range.granularity).toBe('day');
  });

  it('falls back to the default range for an unknown key', () => {
    expect(resolveDateRange({ range: '99y' }, NOW).key).toBe(DEFAULT_RANGE);
  });
});

describe('isDateRangeKey', () => {
  it('recognises the supported ranges only', () => {
    expect(isDateRangeKey('24h')).toBe(true);
    expect(isDateRangeKey('7d')).toBe(true);
    expect(isDateRangeKey('30d')).toBe(true);
    expect(isDateRangeKey('90d')).toBe(true);
    expect(isDateRangeKey('1y')).toBe(false);
    expect(isDateRangeKey(undefined)).toBe(false);
  });
});

describe('describeDateRange', () => {
  it('renders a human readable UTC range', () => {
    const range = resolveDateRange({ range: '24h' }, NOW);
    const label = describeDateRange(range);

    expect(label).toContain('→');
    expect(label).toContain('UTC');
  });
});
