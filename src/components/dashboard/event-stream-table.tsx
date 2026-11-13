import type { RecentEvent } from '@/lib/stats';
import { formatRelativeTime, formatTimestamp, truncate } from '@/lib/format';

function renderProperties(properties: RecentEvent['properties']): string {
  if (!properties || Object.keys(properties).length === 0) return '—';
  return truncate(JSON.stringify(properties), 80);
}

/** The raw event feed, newest first. */
export function EventStreamTable({ events }: { events: RecentEvent[] }) {
  if (events.length === 0) {
    return (
      <p className="px-1 py-8 text-center text-xs text-slate-500">
        No events have been received for this project yet.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-[11px] uppercase tracking-wide text-slate-500">
          <tr className="border-b border-surface-border">
            <th scope="col" className="py-2 pr-4 font-medium">
              Event
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              When (UTC)
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              Visitor
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              Properties
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-border/60">
          {events.map((event) => (
            <tr key={event.id} className="align-top">
              <td className="py-2 pr-4">
                <span className="font-mono text-slate-200">{event.name}</span>
                {event.isError ? (
                  <span className="ml-2 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-red-400">
                    error
                  </span>
                ) : null}
              </td>
              <td className="py-2 pr-4 text-slate-400">
                <span title={formatTimestamp(event.timestamp)}>
                  {formatRelativeTime(event.timestamp)}
                </span>
              </td>
              <td className="py-2 pr-4 font-mono text-slate-400">
                {truncate(event.visitorId, 18)}
              </td>
              <td className="py-2 pr-4 text-slate-500">
                <span className="font-mono">{renderProperties(event.properties)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
