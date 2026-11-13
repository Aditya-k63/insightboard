import Link from 'next/link';
import type { ReactNode } from 'react';

import { SignOutButton } from '@/components/auth/sign-out-button';

export interface DashboardShellProps {
  user: { name: string; email: string };
  workspaces: { workspaceId: string; workspaceName: string }[];
  children: ReactNode;
}

/** Chrome around every dashboard page: brand, workspace context and account actions. */
export function DashboardShell({ user, workspaces, children }: DashboardShellProps) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-surface-border bg-surface-raised/60 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-4">
            <Link href="/dashboard" className="text-sm font-semibold tracking-tight text-slate-100">
              InsightBoard
            </Link>
            {workspaces.length > 0 ? (
              <span className="hidden text-xs text-slate-500 sm:inline">
                {workspaces.length === 1
                  ? workspaces[0]?.workspaceName
                  : `${workspaces.length} workspaces`}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium text-slate-200">{user.name}</p>
              <p className="text-[11px] text-slate-500">{user.email}</p>
            </div>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>
    </div>
  );
}
