import type { ReactNode } from 'react';

export interface ChartPanelProps {
  title: string;
  description?: string;
  isEmpty?: boolean;
  emptyMessage?: string;
  action?: ReactNode;
  children: ReactNode;
}

/**
 * Shared chrome for every chart on the dashboard: title, optional caption,
 * an optional action slot and a consistent empty state.
 */
export function ChartPanel({
  title,
  description,
  isEmpty = false,
  emptyMessage = 'No data in the selected range yet.',
  action,
  children,
}: ChartPanelProps) {
  return (
    <section className="rounded-xl border border-surface-border bg-surface-raised p-5 shadow-sm">
      <header className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-slate-100">{title}</h2>
          {description ? <p className="mt-1 text-xs text-slate-400">{description}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>

      {isEmpty ? (
        <div
          data-testid="chart-empty"
          className="flex h-40 items-center justify-center rounded-lg border border-dashed border-surface-border text-xs text-slate-500"
        >
          {emptyMessage}
        </div>
      ) : (
        <div data-testid="chart-body">{children}</div>
      )}
    </section>
  );
}
