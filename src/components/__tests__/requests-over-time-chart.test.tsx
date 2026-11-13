import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { TimeSeriesPoint } from '@/lib/aggregation';

/**
 * Recharts measures the DOM to size the chart, which jsdom cannot do. The
 * chart primitives are therefore replaced with light weight stubs that record
 * the props the component passes down, so the test asserts on the data
 * mapping rather than on the rendered SVG.
 */
vi.mock('recharts', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  const createElement = React.createElement;

  return {
    ResponsiveContainer: ({ children }: { children: ReactNode }) =>
      createElement('div', { 'data-testid': 'responsive-container' }, children),
    // The stub renders an <svg> so the gradient definitions nested inside
    // the chart stay in an SVG context, exactly like the real component.
    AreaChart: ({ children, data }: { children: ReactNode; data?: unknown[] }) =>
      createElement(
        'svg',
        { 'data-testid': 'area-chart', 'data-points': String(data?.length ?? 0) },
        children,
      ),
    Area: ({ dataKey }: { dataKey?: string }) =>
      createElement('div', { 'data-testid': 'area', 'data-key': String(dataKey) }),
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
  };
});

const { RequestsOverTimeChart } = await import('@/components/charts/requests-over-time-chart');

const DATA: TimeSeriesPoint[] = [
  {
    bucket: '2026-03-01T00:00:00.000Z',
    count: 12,
    errorCount: 1,
    uniqueVisitors: 8,
    errorRate: 0.0833,
  },
  {
    bucket: '2026-03-01T01:00:00.000Z',
    count: 30,
    errorCount: 3,
    uniqueVisitors: 21,
    errorRate: 0.1,
  },
  {
    bucket: '2026-03-01T02:00:00.000Z',
    count: 0,
    errorCount: 0,
    uniqueVisitors: 0,
    errorRate: 0,
  },
];

describe('RequestsOverTimeChart', () => {
  it('renders one data point per bucket', () => {
    render(<RequestsOverTimeChart data={DATA} />);

    expect(screen.getByTestId('area-chart')).toHaveAttribute('data-points', '3');
  });

  it('plots the event count series', () => {
    render(<RequestsOverTimeChart data={DATA} />);

    expect(screen.getByTestId('area')).toHaveAttribute('data-key', 'count');
  });

  it('renders without data', () => {
    render(<RequestsOverTimeChart data={[]} />);

    expect(screen.getByTestId('area-chart')).toHaveAttribute('data-points', '0');
  });
});
