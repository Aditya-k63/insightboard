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

export interface UniqueVisitorsChartProps {
  data: TimeSeriesPoint[];
  granularity?: Granularity;
  height?: number;
}

/** Distinct visitors per bucket. */
export function UniqueVisitorsChart({
  data,
  granularity = 'hour',
  height = 280,
}: UniqueVisitorsChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <defs>
          <linearGradient id="visitorsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#34d399" stopOpacity={0.35} />
            <stop offset="95%" stopColor="#34d399" stopOpacity={0} />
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
          dataKey="uniqueVisitors"
          name="visitors"
          stroke="#34d399"
          strokeWidth={2}
          fill="url(#visitorsFill)"
          dot={false}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
