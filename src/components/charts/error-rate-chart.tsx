'use client';

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import type { Granularity, TimeSeriesPoint } from '@/lib/aggregation';
import { formatBucketLabel } from '@/lib/format';

import { ChartTooltip } from './chart-tooltip';

export interface ErrorRateChartProps {
  data: TimeSeriesPoint[];
  granularity?: Granularity;
  height?: number;
}

/** Share of events that were classified as errors, per bucket. */
export function ErrorRateChart({ data, granularity = 'hour', height = 280 }: ErrorRateChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
        <XAxis
          dataKey="bucket"
          tickFormatter={(value: string) => formatBucketLabel(value, granularity)}
          stroke="#475569"
          fontSize={11}
          tickLine={false}
          axisLine={false}
          minTickGap={28}
        />
        <YAxis
          stroke="#475569"
          fontSize={11}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => `${(value * 100).toFixed(0)}%`}
          domain={[0, 'auto']}
        />
        <Tooltip content={<ChartTooltip granularity={granularity} />} />
        <Line
          type="monotone"
          dataKey="errorRate"
          name="error rate"
          stroke="#f87171"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
