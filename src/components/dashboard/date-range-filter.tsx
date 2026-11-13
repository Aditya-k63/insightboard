'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { DATE_RANGE_KEYS, type DateRangeKey } from '@/lib/date-range';

const LABELS: Record<DateRangeKey, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

/**
 * Updates the `range` query parameter. Server components re-render with the
 * new range, so no client side data fetching is involved.
 */
export function DateRangeFilter({ value }: { value: DateRangeKey }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const onChange = (next: DateRangeKey) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('range', next);
    router.push(`${pathname}?${params.toString()}`);
  };

  return (
    <div
      role="group"
      aria-label="Date range"
      className="inline-flex overflow-hidden rounded-lg border border-surface-border bg-surface-raised"
    >
      {DATE_RANGE_KEYS.map((key) => {
        const active = key === value;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={active}
            className={`px-3 py-1.5 text-xs font-medium transition-colors ${
              active
                ? 'bg-accent text-white'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            {LABELS[key]}
          </button>
        );
      })}
    </div>
  );
}
