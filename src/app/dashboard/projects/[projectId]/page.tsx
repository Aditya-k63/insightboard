import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { ChartPanel } from '@/components/charts/chart-panel';
import { ErrorRateChart } from '@/components/charts/error-rate-chart';
import { RequestsOverTimeChart } from '@/components/charts/requests-over-time-chart';
import { TopEventsChart } from '@/components/charts/top-events-chart';
import { UniqueVisitorsChart } from '@/components/charts/unique-visitors-chart';
import { DateRangeFilter } from '@/components/dashboard/date-range-filter';
import { EventStreamTable } from '@/components/dashboard/event-stream-table';
import { ProjectSwitcher } from '@/components/dashboard/project-switcher';
import { TopEventsTable } from '@/components/dashboard/top-events-table';
import { ClientOnly } from '@/components/ui/client-only';
import { StatCard } from '@/components/ui/stat-card';
import { describeDateRange, resolveDateRange } from '@/lib/date-range';
import { formatNumber, formatPercent } from '@/lib/format';
import { prismaTenancyRepository } from '@/lib/repositories/tenancy-repository';
import { getCurrentSession } from '@/lib/session';
import { getProjectStatsForUser } from '@/lib/stats';
import { AuthorizationError, listAccessibleProjects, NotFoundError } from '@/lib/tenancy';

export const dynamic = 'force-dynamic';

interface ProjectPageProps {
  params: { projectId: string };
  searchParams: Record<string, string | string[] | undefined>;
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProjectDashboardPage({ params, searchParams }: ProjectPageProps) {
  const session = await getCurrentSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  const range = resolveDateRange({ range: firstValue(searchParams.range) });
  const projects = await listAccessibleProjects(prismaTenancyRepository, session.user.id);

  let stats;
  try {
    stats = await getProjectStatsForUser(session.user.id, {
      projectId: params.projectId,
      from: range.from,
      to: range.to,
      granularity: range.granularity,
    });
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) {
      return <AccessDenied projectId={params.projectId} />;
    }
    throw error;
  }

  const hasEvents = stats.totals.events > 0;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">
            {stats.project.workspaceName}
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-100">
            {stats.project.name}
          </h1>
          <p className="mt-1 text-xs text-slate-500">{describeDateRange(range)}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Suspense fallback={null}>
            <ProjectSwitcher
              projects={projects.map((project) => ({
                id: project.projectId,
                name: project.projectName,
                workspaceName: project.workspaceName,
              }))}
              activeProjectId={stats.project.id}
            />
          </Suspense>
          <Suspense fallback={null}>
            <DateRangeFilter value={range.key} />
          </Suspense>
          <Link
            href={`/dashboard/projects/${stats.project.id}/keys`}
            className="rounded-lg border border-surface-border px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600"
          >
            API keys
          </Link>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Events"
          value={formatNumber(stats.totals.events)}
          hint={`${stats.timeSeries.length} buckets at ${stats.range.granularity} granularity`}
        />
        <StatCard
          label="Unique visitors"
          value={formatNumber(stats.totals.uniqueVisitors)}
          hint="Distinct visitor ids in range"
          tone="success"
        />
        <StatCard
          label="Error rate"
          value={formatPercent(stats.totals.errorRate, 2)}
          hint={`${formatNumber(stats.totals.errors)} failed events`}
          tone={stats.totals.errorRate > 0.05 ? 'danger' : 'default'}
        />
        <StatCard
          label="Top event"
          value={stats.topEvents[0]?.name ?? '—'}
          hint={
            stats.topEvents[0]
              ? `${formatNumber(stats.topEvents[0].count)} events (${formatPercent(stats.topEvents[0].share, 1)})`
              : 'No events in range'
          }
        />
      </section>

      <section>
        <ChartPanel
          title="Requests over time"
          description="Total events received per bucket, served from the pre-aggregated rollup tables."
          isEmpty={!hasEvents}
        >
          <ClientOnly
            fallback={<div className="h-64 animate-pulse rounded-lg bg-surface-border/40" />}
          >
            <RequestsOverTimeChart data={stats.timeSeries} granularity={stats.range.granularity} />
          </ClientOnly>
        </ChartPanel>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <ChartPanel
          title="Top events"
          description="Event names ordered by volume in the selected range."
          isEmpty={stats.topEvents.length === 0}
        >
          <ClientOnly
            fallback={<div className="h-64 animate-pulse rounded-lg bg-surface-border/40" />}
          >
            <TopEventsChart data={stats.topEvents} />
          </ClientOnly>
        </ChartPanel>

        <ChartPanel
          title="Error rate"
          description="Share of events classified as errors per bucket."
          isEmpty={!hasEvents}
        >
          <ClientOnly
            fallback={<div className="h-64 animate-pulse rounded-lg bg-surface-border/40" />}
          >
            <ErrorRateChart data={stats.timeSeries} granularity={stats.range.granularity} />
          </ClientOnly>
        </ChartPanel>

        <ChartPanel
          title="Unique visitors"
          description="Distinct visitors per bucket, from the visitor rollup table."
          isEmpty={!hasEvents}
        >
          <ClientOnly
            fallback={<div className="h-64 animate-pulse rounded-lg bg-surface-border/40" />}
          >
            <UniqueVisitorsChart data={stats.timeSeries} granularity={stats.range.granularity} />
          </ClientOnly>
        </ChartPanel>

        <ChartPanel
          title="Event breakdown"
          description="Volume, visitors and error rate per event."
        >
          <TopEventsTable events={stats.topEvents} />
        </ChartPanel>
      </section>

      <section>
        <ChartPanel
          title="Live event stream"
          description="The most recent raw events for this project."
        >
          <EventStreamTable events={stats.recentEvents} />
        </ChartPanel>
      </section>
    </div>
  );
}

function AccessDenied({ projectId }: { projectId: string }) {
  return (
    <div className="rounded-xl border border-surface-border bg-surface-raised p-10 text-center">
      <h1 className="text-base font-semibold text-slate-100">This project is not available</h1>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
        The project <span className="font-mono text-slate-300">{projectId}</span> does not exist, or
        it belongs to a workspace you are not a member of.
      </p>
      <Link
        href="/dashboard"
        className="mt-6 inline-block rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white"
      >
        Back to your projects
      </Link>
    </div>
  );
}
