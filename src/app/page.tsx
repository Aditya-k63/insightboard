import Link from 'next/link';

const FEATURES = [
  {
    title: 'Event ingestion API',
    body: 'A project scoped API key authenticates batched events. Payloads are validated with Zod and rejected events are reported back per index.',
  },
  {
    title: 'Pre-aggregated rollups',
    body: 'Raw events are folded into hourly and daily buckets, so the dashboard reads small rollup tables instead of scanning millions of rows.',
  },
  {
    title: 'Multi-tenant by construction',
    body: 'Workspace, project and key are linked. Every query resolves the caller membership first, so a project id from a request is never trusted on its own.',
  },
  {
    title: 'Interactive dashboard',
    body: 'Server components fetch the read model, Recharts renders the trends, and the filters are plain query parameters that can be shared.',
  },
];

export default function LandingPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16">
      <div className="animate-fade-in">
        <span className="inline-flex items-center gap-2 rounded-full border border-surface-border bg-surface-raised px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
          Product analytics, self hosted
        </span>

        <h1 className="mt-6 text-4xl font-semibold tracking-tight text-slate-100 sm:text-5xl">
          InsightBoard
        </h1>

        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-400">
          A multi-tenant analytics service in the spirit of Plausible and Amplitude: an events API,
          pre-aggregated rollups and a dashboard that answers the questions a product team actually
          asks.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            href="/login"
            className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-soft"
          >
            Sign in
          </Link>
          <Link
            href="/dashboard"
            className="rounded-lg border border-surface-border bg-surface-raised px-5 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:border-slate-600"
          >
            Open the dashboard
          </Link>
        </div>

        <dl className="mt-14 grid gap-4 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <div
              key={feature.title}
              className="rounded-xl border border-surface-border bg-surface-raised p-5 shadow-sm"
            >
              <dt className="text-sm font-semibold text-slate-100">{feature.title}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-slate-400">{feature.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </main>
  );
}
