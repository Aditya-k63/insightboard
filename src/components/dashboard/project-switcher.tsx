'use client';

import { useRouter } from 'next/navigation';

export interface ProjectOption {
  id: string;
  name: string;
  workspaceName: string;
}

/** Switches between the projects the signed-in user has access to. */
export function ProjectSwitcher({
  projects,
  activeProjectId,
}: {
  projects: ProjectOption[];
  activeProjectId?: string;
}) {
  const router = useRouter();

  if (projects.length === 0) return null;

  const onChange = (projectId: string) => {
    router.push(`/dashboard/projects/${projectId}`);
  };

  return (
    <label className="inline-flex items-center gap-2 text-xs text-slate-400">
      <span className="sr-only">Project</span>
      <select
        aria-label="Select project"
        value={activeProjectId ?? ''}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-lg border border-surface-border bg-surface-raised px-3 py-1.5 text-xs font-medium text-slate-200 outline-none focus:border-accent"
      >
        {!activeProjectId ? <option value="">Select a project</option> : null}
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name} · {project.workspaceName}
          </option>
        ))}
      </select>
    </label>
  );
}
