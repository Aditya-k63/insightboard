import type { TopEvent } from '@/lib/aggregation';
import { formatNumber, formatPercent } from '@/lib/format';

/** Ranked list of the most frequent event names in the selected range. */
export function TopEventsTable({ events }: { events: TopEvent[] }) {
  if (events.length === 0) {
    return <p className="px-1 py-8 text-center text-xs text-slate-500">No events in range.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-[11px] uppercase tracking-wide text-slate-500">
          <tr className="border-b border-surface-border">
            <th scope="col" className="py-2 pr-4 font-medium">
              #
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              Event
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              Events
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              Visitors
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              Errors
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              Error rate
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Share
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-border/60">
          {events.map((event, index) => (
            <tr key={event.name}>
              <td className="py-2 pr-4 text-slate-500">{index + 1}</td>
              <td className="py-2 pr-4 font-mono text-slate-200">{event.name}</td>
              <td className="py-2 pr-4 text-right tabular-nums text-slate-300">
                {formatNumber(event.count)}
              </td>
              <td className="py-2 pr-4 text-right tabular-nums text-slate-400">
                {formatNumber(event.uniqueVisitors)}
              </td>
              <td className="py-2 pr-4 text-right tabular-nums text-slate-400">
                {formatNumber(event.errorCount)}
              </td>
              <td
                className={`py-2 pr-4 text-right tabular-nums ${
                  event.errorRate > 0.05 ? 'text-red-400' : 'text-slate-400'
                }`}
              >
                {formatPercent(event.errorRate, 2)}
              </td>
              <td className="py-2 text-right tabular-nums text-slate-500">
                {formatPercent(event.share, 1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
