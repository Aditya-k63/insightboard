'use client';

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import type { Granularity, TimeSeriesPoint } from '@/lib/aggregation';
import { formatBucketLabel } from '@/lib/format';

import { ChartTooltip } from './chart-tooltip';

export interface RequestsOverTimeChartProps {
  data: TimeSeriesPoint[];
  granularity?: Granularity;
  height?: number;
}

/** Total number of events received per bucket. */
export function RequestsOverTimeChart({
  data,
  granularity = 'hour',
  height = 280,
}: RequestsOverTimeChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <defs>
          <linearGradient id="requestsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#818cf8" stopOpacity={0.4} />
            <stop offset="95%" stopColor="#818cf8" stopOpacity={0} />
          </linearGradient>
        </defs>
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
          allowDecimals={false}
        />
        <Tooltip content={<ChartTooltip granularity={granularity} />} />
        <Area
          type="monotone"
          dataKey="count"
          name="events"
          stroke="#818cf8"
          strokeWidth={2}
          fill="url(#requestsFill)"
          dot={false}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
