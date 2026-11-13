'use client';

import type { TooltipProps } from 'recharts';
import { formatBucketLabel, formatNumber, formatPercent } from '@/lib/format';
import type { Granularity } from '@/lib/aggregation';

/**
 * Shared tooltip. Recharts passes a `payload` array of the active data points;
 * the label is the raw bucket ISO timestamp.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  granularity = 'hour',
  valueFormatter = formatNumber,
}: TooltipProps<number, string> & {
  granularity?: Granularity;
  valueFormatter?: (value: number) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const bucket = typeof label === 'string' ? label : '';
  const entries = payload.filter((entry) => entry.value !== undefined && entry.value !== null);

  return (
    <div className="rounded-lg border border-surface-border bg-slate-950/95 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1 font-medium text-slate-300">
        {bucket ? formatBucketLabel(bucket, granularity) : ''}
      </p>
      <ul className="space-y-0.5">
        {entries.map((entry) => (
          <li key={String(entry.dataKey)} className="flex items-center gap-2 text-slate-400">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: entry.color ?? '#818cf8' }}
            />
            <span className="capitalize">{String(entry.name ?? entry.dataKey)}</span>
            <span className="ml-auto font-mono text-slate-100">
              {entry.dataKey === 'errorRate'
                ? formatPercent(Number(entry.value))
                : valueFormatter(Number(entry.value))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
