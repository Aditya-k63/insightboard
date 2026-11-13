'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import type { TopEvent } from '@/lib/aggregation';
import { formatNumber } from '@/lib/format';

import { ChartTooltip } from './chart-tooltip';

export interface TopEventsChartProps {
  data: TopEvent[];
  height?: number;
}

/** The highest volume event names in the selected range. */
export function TopEventsChart({ data, height = 280 }: TopEventsChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 24 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
        <XAxis
          type="number"
          stroke="#475569"
          fontSize={11}
          tickLine={false}
          axisLine={false}
          allowDecimals={false}
        />
        <YAxis
          type="category"
          dataKey="name"
          stroke="#94a3b8"
          fontSize={11}
          tickLine={false}
          axisLine={false}
          width={120}
        />
        <Tooltip content={<ChartTooltip valueFormatter={formatNumber} />} />
        <Bar dataKey="count" name="events" fill="#6366f1" radius={[0, 4, 4, 0]} barSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}
