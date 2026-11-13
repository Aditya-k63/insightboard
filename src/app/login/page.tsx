import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';

import { LoginForm } from '@/components/auth/login-form';
import { isGitHubAuthEnabled } from '@/lib/env';

export const metadata: Metadata = {
  title: 'Sign in',
};

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <Link href="/" className="text-lg font-semibold tracking-tight text-slate-100">
            InsightBoard
          </Link>
          <p className="mt-2 text-sm text-slate-400">Sign in to open your analytics dashboard.</p>
        </div>

        <div className="rounded-xl border border-surface-border bg-surface-raised p-6 shadow-sm">
          <Suspense fallback={<p className="text-xs text-slate-500">Loading sign in…</p>}>
            <LoginForm githubEnabled={isGitHubAuthEnabled()} />
          </Suspense>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">
          Demo account: <span className="font-mono text-slate-400">demo@insightboard.dev</span> /{' '}
          <span className="font-mono text-slate-400">demo1234</span>
        </p>
      </div>
    </main>
  );
}
