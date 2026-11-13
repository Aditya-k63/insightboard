import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { DashboardShell } from '@/components/dashboard/dashboard-shell';
import { prismaTenancyRepository } from '@/lib/repositories/tenancy-repository';
import { getCurrentSession } from '@/lib/session';
import { listAccessibleWorkspaces } from '@/lib/tenancy';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getCurrentSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  const workspaces = await listAccessibleWorkspaces(prismaTenancyRepository, session.user.id);

  return (
    <DashboardShell
      user={{
        name: session.user.name ?? 'Analyst',
        email: session.user.email ?? '',
      }}
      workspaces={workspaces}
    >
      {children}
    </DashboardShell>
  );
}
