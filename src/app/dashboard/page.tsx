import Link from 'next/link';
import { redirect } from 'next/navigation';

import { prismaTenancyRepository } from '@/lib/repositories/tenancy-repository';
import { getCurrentSession } from '@/lib/session';
import { listAccessibleProjects } from '@/lib/tenancy';

export const dynamic = 'force-dynamic';

export default async function DashboardHomePage() {
  const session = await getCurrentSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  const projects = await listAccessibleProjects(prismaTenancyRepository, session.user.id);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">Projects</h1>
        <p className="mt-1 text-sm text-slate-400">
          Every project you can see, scoped to the workspaces you are a member of.
        </p>
      </header>

      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-surface-border p-10 text-center">
          <p className="text-sm text-slate-400">You are not a member of any project yet.</p>
          <p className="mt-1 text-xs text-slate-500">
            Ask a workspace owner to invite you, or run the seed script to create a demo workspace.
          </p>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <li
              key={project.projectId}
              className="flex flex-col rounded-xl border border-surface-border bg-surface-raised p-5 shadow-sm transition-colors hover:border-slate-600"
            >
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                {project.workspaceName}
              </p>
              <h2 className="mt-1 text-base font-semibold text-slate-100">{project.projectName}</h2>
              <div className="mt-4 flex items-center gap-2 text-xs">
                <Link
                  href={`/dashboard/projects/${project.projectId}`}
                  className="rounded-lg bg-accent px-3 py-1.5 font-medium text-white transition-colors hover:bg-accent-soft"
                >
                  Open dashboard
                </Link>
                <Link
                  href={`/dashboard/projects/${project.projectId}/keys`}
                  className="rounded-lg border border-surface-border px-3 py-1.5 font-medium text-slate-300 transition-colors hover:border-slate-600"
                >
                  API keys
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
